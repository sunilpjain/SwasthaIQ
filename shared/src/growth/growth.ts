import type { Sex } from '../index';
import { isIsoDate } from '../age';
import { IAP_BMI, IAP_BMI_LINES, IAP_HEIGHT, IAP_LINES, IAP_WEIGHT, type IapRow } from './iap';
import { centileZ, lmsAt, lmsValue, lmsZ, normalCdf, type LmsRow } from './lms';
import {
  WHO_BMI_FOR_AGE,
  WHO_HEAD_FOR_AGE,
  WHO_LENGTH_FOR_AGE,
  WHO_WEIGHT_FOR_AGE,
  WHO_WEIGHT_FOR_HEIGHT,
  WHO_WEIGHT_FOR_LENGTH,
} from './who-lms';

/**
 * DIG-119: a child's growth against the WHO standards (birth to 5 years, exact centiles from
 * LMS) and the IAP 2015 references (5 to 18 years, centile bands from the printed tables).
 * Fixed code with test tables, never AI. Everything here warns only.
 *
 * Readings are ordinary consult fields in the vitals section, so a signed visit's readings are
 * read-only like the rest of the note. Weight is the existing vitals.weight_kg.
 */
export const GROWTH_FIELD = {
  weight: 'vitals.weight_kg',
  /** Lying, under 2 years. */
  length: 'vitals.length_cm',
  /** Standing, 2 years and over. */
  height: 'vitals.height_cm',
  /** Under 3 years. */
  head: 'vitals.head_circ_cm',
} as const;

export const GROWTH_FIELD_KEYS: string[] = [GROWTH_FIELD.length, GROWTH_FIELD.height, GROWTH_FIELD.head];

/** Up to this age WHO; from it, IAP (the WHO age tables end at 1826 days). */
export const WHO_LAST_DAY = 1826;
const IAP_LAST_YEAR = 18;
/** WHO: a length taken lying is 0.7 cm more than a height taken standing. */
const LYING_STANDING_CM = 0.7;
const DAYS_PER_YEAR = 365.25;

/** The centile lines drawn on the charts, and used to spot a fall across two of them. */
export const CENTILE_LINES = IAP_LINES;

export type GrowthMeasure = 'weight' | 'stature' | 'head' | 'bmi' | 'weightForStature';

export const GROWTH_LABEL: Record<GrowthMeasure, string> = {
  weight: 'Weight',
  stature: 'Length / height',
  head: 'Head circumference',
  bmi: 'BMI',
  weightForStature: 'Weight for length / height',
};

export interface Centile {
  source: 'WHO' | 'IAP';
  /** WHO: the exact centile, 0–100. IAP: null (the paper prints bands only). */
  centile: number | null;
  /** How many of the reference's lines the reading is above (0 = below the lowest). */
  band: number;
  /** "25th centile", "25th–50th centile", "below 3rd centile". */
  text: string;
  /** Amber: "Below 3rd centile", "Above 97th centile", "Overweight (IAP)". Null when fine. */
  warn: string | null;
}

/** One visit's readings, as the API sends them (signed visits, oldest first). */
export interface GrowthVisit {
  visitId: string;
  date: string;
  weightKg: number | null;
  lengthCm: number | null;
  heightCm: number | null;
  headCm: number | null;
}

export interface Child {
  sex: Sex;
  dateOfBirth: string | null;
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Age in days on a date, or null without a usable date of birth. */
export function ageDays(child: Child, date: string): number | null {
  if (!child.dateOfBirth || !isIsoDate(child.dateOfBirth) || !isIsoDate(date)) return null;
  const d = daysBetween(child.dateOfBirth, date);
  return d >= 0 ? d : null;
}

/** A positive number from a field ("8.2", "8.2 kg"), else null. */
export function growthNumber(value: string | null | undefined): number | null {
  const m = /^\s*(\d{1,3}(?:\.\d{1,2})?)\s*(?:kg|cm)?\s*$/i.exec(value ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 ? n : null;
}

/** Which stature field the consult offers: length under 2 years, height from 2. */
export function statureField(child: Child, ageYears: number, date: string): 'length' | 'height' {
  const days = ageDays(child, date);
  if (days !== null) return days < 731 ? 'length' : 'height';
  return ageYears < 2 ? 'length' : 'height';
}

/** Head circumference is asked for under 3 years. */
export function wantsHead(child: Child, ageYears: number, date: string): boolean {
  const days = ageDays(child, date);
  return days !== null ? days < 3 * DAYS_PER_YEAR : ageYears < 3;
}

const sexKey = (sex: Sex): 'M' | 'F' | null => (sex === 'M' || sex === 'F' ? sex : null);

/** "1st", "2nd", "23rd", "0.4th". */
export function ordinal(n: number): string {
  if (!Number.isInteger(n)) return `${n}th`;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** The WHO centile as shown: whole numbers, one decimal near the ends. */
function whoText(c: number): string {
  if (c < 0.1) return 'below 0.1st centile';
  if (c > 99.9) return 'above 99.9th centile';
  if (c < 1 || c > 99) return `${ordinal(Math.round(c * 10) / 10)} centile`;
  return `${ordinal(Math.round(c))} centile`;
}

function fromWho(rows: LmsRow[] | undefined, x: number, value: number): Centile | null {
  const lms = rows ? lmsAt(rows, x) : null;
  if (!lms) return null;
  const z = lmsZ(value, ...lms);
  const c = normalCdf(z) * 100;
  return {
    source: 'WHO',
    centile: c,
    band: CENTILE_LINES.filter((l) => l < c).length,
    text: whoText(c),
    warn: c < 3 ? 'Below 3rd centile' : c > 97 ? 'Above 97th centile' : null,
  };
}

/** The printed centile values at an age, interpolated between the two printed half-years. */
export function iapLinesAt(rows: IapRow[], years: number): number[] | null {
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  if (years < first[0] || years > last[0]) return null;
  const i = Math.min(rows.length - 2, Math.floor((years - first[0]) * 2));
  const a = rows[i]!;
  const b = rows[i + 1]!;
  const t = (years - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((v, k) => v + t * (b[k + 1]! - v));
}

function fromIap(rows: IapRow[], years: number, value: number, bmi: boolean): Centile | null {
  const lines = iapLinesAt(rows, years);
  if (!lines) return null;
  const band = lines.filter((l) => l < value).length;
  const names = (bmi ? IAP_BMI_LINES : IAP_LINES).map((l) => (typeof l === 'number' ? ordinal(l) : l));
  let text: string;
  let warn: string | null = null;
  if (band === 0) {
    text = 'below 3rd centile';
    warn = 'Below 3rd centile';
  } else if (bmi && band === 5) {
    text = 'above 50th centile, below adult-equivalent 23';
  } else if (bmi && band === 6) {
    text = 'overweight (adult-equivalent 23)';
    warn = 'Overweight (IAP)';
  } else if (bmi && band === 7) {
    text = 'obese (adult-equivalent 27)';
    warn = 'Obese (IAP)';
  } else if (band === names.length) {
    text = 'above 97th centile';
    warn = 'Above 97th centile';
  } else {
    text = `${names[band - 1]}–${names[band]} centile`;
  }
  return { source: 'IAP', centile: null, band, text, warn };
}

/**
 * The centile of one reading, or a reason there is none. `stature` takes the measured posture:
 * WHO adjusts a lying length after 2 years, and a standing height before, by 0.7 cm.
 */
export function centileFor(
  measure: GrowthMeasure,
  value: number,
  child: Child,
  date: string,
  opts: { lying?: boolean; statureCm?: number | null } = {},
): Centile | { none: string } {
  const sex = sexKey(child.sex);
  if (!sex) return { none: 'no growth chart for this sex' };
  const days = ageDays(child, date);
  if (days === null) return { none: 'add date of birth for centile' };
  const years = days / DAYS_PER_YEAR;
  if (years > IAP_LAST_YEAR) return { none: 'no growth chart over 18 years' };
  const who = days <= WHO_LAST_DAY;
  let c: Centile | null = null;
  switch (measure) {
    case 'weight':
      c = who ? fromWho(WHO_WEIGHT_FOR_AGE[sex], days, value) : fromIap(IAP_WEIGHT[sex], years, value, false);
      break;
    case 'stature': {
      let v = value;
      if (who && opts.lying === true && days >= 731) v -= LYING_STANDING_CM;
      if (who && opts.lying === false && days < 731) v += LYING_STANDING_CM;
      c = who ? fromWho(WHO_LENGTH_FOR_AGE[sex], days, v) : fromIap(IAP_HEIGHT[sex], years, value, false);
      break;
    }
    case 'head':
      if (!who) return { none: 'head circumference chart to 5 years only' };
      c = fromWho(WHO_HEAD_FOR_AGE[sex], days, value);
      break;
    case 'bmi':
      c = who ? fromWho(WHO_BMI_FOR_AGE[sex], days, value) : fromIap(IAP_BMI[sex], years, value, true);
      break;
    case 'weightForStature': {
      if (!who || !opts.statureCm) return { none: 'weight-for-length / height chart to 5 years only' };
      const table = days < 731 ? WHO_WEIGHT_FOR_LENGTH[sex] : WHO_WEIGHT_FOR_HEIGHT[sex];
      c = fromWho(table, Math.round(opts.statureCm * 10) / 10, value);
      if (!c) return { none: 'length / height outside the chart' };
      break;
    }
  }
  return c ?? { none: 'outside the chart' };
}

export const isCentile = (c: Centile | { none: string }): c is Centile => 'band' in c;

export interface GrowthLine {
  measure: GrowthMeasure;
  /** "Weight 8.2 kg". */
  value: string;
  /** "25th centile" or "add date of birth for centile". */
  centile: string;
  warn: string | null;
  band: number | null;
  source: 'WHO' | 'IAP' | null;
}

const fmt = (n: number) => String(Math.round(n * 10) / 10);

/** BMI in kg/m² from weight and length or height. */
export function bmiOf(weightKg: number, statureCm: number): number {
  return weightKg / Math.pow(statureCm / 100, 2);
}

/** One visit's readings with their centiles: "Weight 8.2 kg · 25th centile". */
export function growthLines(v: GrowthVisit, child: Child): GrowthLine[] {
  const out: GrowthLine[] = [];
  const add = (measure: GrowthMeasure, value: string, c: Centile | { none: string }) =>
    out.push({
      measure,
      value,
      centile: isCentile(c) ? c.text : c.none,
      warn: isCentile(c) ? c.warn : null,
      band: isCentile(c) ? c.band : null,
      source: isCentile(c) ? c.source : null,
    });
  const stature = v.lengthCm ?? v.heightCm;
  const lying = v.lengthCm !== null;
  if (v.weightKg !== null)
    add('weight', `Weight ${fmt(v.weightKg)} kg`, centileFor('weight', v.weightKg, child, v.date));
  if (stature !== null) {
    add(
      'stature',
      `${lying ? 'Length' : 'Height'} ${fmt(stature)} cm`,
      centileFor('stature', stature, child, v.date, { lying }),
    );
  }
  if (v.headCm !== null) add('head', `Head ${fmt(v.headCm)} cm`, centileFor('head', v.headCm, child, v.date));
  if (v.weightKg !== null && stature !== null) {
    const bmi = bmiOf(v.weightKg, stature);
    add('bmi', `BMI ${fmt(bmi)}`, centileFor('bmi', bmi, child, v.date));
    const wfs = centileFor('weightForStature', v.weightKg, child, v.date, { statureCm: stature });
    if (isCentile(wfs)) add('weightForStature', `Weight for ${lying ? 'length' : 'height'}`, wfs);
  }
  return out;
}

/**
 * A fall across two or more centile lines between the last two visits with that reading. BMI is
 * compared only within one reference (the WHO and IAP BMI lines differ).
 */
export function growthFalls(visits: GrowthVisit[], child: Child): string[] {
  const measures: GrowthMeasure[] = ['weight', 'stature', 'head', 'bmi'];
  const out: string[] = [];
  for (const m of measures) {
    const seen = visits
      .map((v) => ({ v, line: growthLines(v, child).find((l) => l.measure === m) }))
      .filter((x): x is { v: GrowthVisit; line: GrowthLine } => x.line?.band != null);
    if (seen.length < 2) continue;
    const prev = seen[seen.length - 2]!;
    const last = seen[seen.length - 1]!;
    if (m === 'bmi' && prev.line.source !== last.line.source) continue;
    const drop = prev.line.band! - last.line.band!;
    if (drop >= 2)
      out.push(`${GROWTH_LABEL[m]} has fallen across ${drop} centile lines since ${prev.v.date}`);
  }
  return out;
}

/** The newest reading of each kind across visits (a visit may record only some). */
export function latestGrowth(visits: GrowthVisit[]): GrowthVisit | null {
  if (!visits.length) return null;
  const last = visits[visits.length - 1]!;
  const pick = <K extends 'weightKg' | 'headCm'>(k: K) =>
    [...visits].reverse().find((v) => v[k] !== null)?.[k] ?? null;
  const statureVisit = [...visits].reverse().find((v) => v.lengthCm !== null || v.heightCm !== null);
  // Weight and stature from the same visit when the latest has both; otherwise the latest of each.
  return {
    visitId: last.visitId,
    date: last.date,
    weightKg: last.weightKg ?? pick('weightKg'),
    lengthCm: last.lengthCm ?? (last.heightCm === null ? (statureVisit?.lengthCm ?? null) : null),
    heightCm: last.heightCm ?? (last.lengthCm === null ? (statureVisit?.heightCm ?? null) : null),
    headCm: last.headCm ?? pick('headCm'),
  };
}

export interface ChartCurve {
  /** "3rd", "50th", "Adult-eq 23". */
  label: string;
  points: [number, number][];
}

export interface GrowthChart {
  source: 'WHO' | 'IAP';
  /** x is age in years. */
  curves: ChartCurve[];
  points: { date: string; x: number; y: number }[];
  unit: string;
}

/**
 * The centile lines for one measure over the child's chart (WHO to 5 years, IAP after), and the
 * child's readings on it. Null without a date of birth, for sex O, or when there is no chart.
 */
export function growthChart(
  measure: Exclude<GrowthMeasure, 'weightForStature'>,
  visits: GrowthVisit[],
  child: Child,
  today: string,
): GrowthChart | null {
  const sex = sexKey(child.sex);
  const now = ageDays(child, today);
  if (!sex || now === null) return null;
  const who = now <= WHO_LAST_DAY;
  if (!who && measure === 'head') return null;
  if (!who && now / DAYS_PER_YEAR > IAP_LAST_YEAR) return null;
  const unit = measure === 'weight' ? 'kg' : measure === 'bmi' ? 'kg/m²' : 'cm';
  let curves: ChartCurve[];
  if (who) {
    const rows = {
      weight: WHO_WEIGHT_FOR_AGE,
      stature: WHO_LENGTH_FOR_AGE,
      head: WHO_HEAD_FOR_AGE,
      bmi: WHO_BMI_FOR_AGE,
    }[measure][sex];
    curves = CENTILE_LINES.map((c) => {
      const z = centileZ(c);
      const points: [number, number][] = [];
      for (const d of [...Array.from({ length: 61 }, (_, i) => i * 30), WHO_LAST_DAY]) {
        const lms = lmsAt(rows, d);
        if (lms) points.push([d / DAYS_PER_YEAR, lmsValue(z, ...lms)]);
      }
      return { label: ordinal(c), points };
    });
  } else {
    const rows = { weight: IAP_WEIGHT, stature: IAP_HEIGHT, bmi: IAP_BMI }[
      measure as 'weight' | 'stature' | 'bmi'
    ][sex];
    const names = measure === 'bmi' ? IAP_BMI_LINES : IAP_LINES;
    curves = names.map((n, k) => ({
      label: typeof n === 'number' ? ordinal(n) : n,
      points: rows.map((r) => [r[0], r[k + 1]!] as [number, number]),
    }));
  }
  const points = visits.flatMap((v) => {
    const d = ageDays(child, v.date);
    if (d === null || (who ? d > WHO_LAST_DAY : d <= WHO_LAST_DAY)) return [];
    const stature = v.lengthCm ?? v.heightCm;
    const y =
      measure === 'weight'
        ? v.weightKg
        : measure === 'stature'
          ? stature
          : measure === 'head'
            ? v.headCm
            : v.weightKg !== null && stature !== null
              ? bmiOf(v.weightKg, stature)
              : null;
    return y === null ? [] : [{ date: v.date, x: d / DAYS_PER_YEAR, y }];
  });
  return { source: who ? 'WHO' : 'IAP', curves, points, unit };
}

const GROWTH_RANGE: Record<string, [number, number]> = {
  [GROWTH_FIELD.length]: [35, 125],
  [GROWTH_FIELD.height]: [60, 210],
  [GROWTH_FIELD.head]: [25, 60],
};

/** "Check this value" for a length, height or head circumference that looks like a typo. Warns only. */
export function growthWarning(key: string, value: string): string | null {
  const range = GROWTH_RANGE[key];
  if (!range || !value.trim()) return null;
  const n = growthNumber(value);
  if (n === null) return 'Numbers only';
  return n < range[0] || n > range[1] ? 'Check this value' : null;
}
