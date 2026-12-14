import { shortDate } from './time';

/**
 * DIG-125: pregnancy care (gynaecology). A pregnancy belongs to the patient, not to a visit. Its
 * status ("Pregnant · 24 w 3 d", "Breastfeeding") shows to every doctor next to the allergies
 * and on every printed summary; the full card is for gynaecology only.
 *
 * Dates are worked out by fixed code with test tables, never by the AI.
 */

export const PREGNANCY_RISKS = [
  'Previous caesarean',
  'Hypertension',
  'Diabetes / GDM',
  'Anaemia',
  'Twins',
  'Other',
] as const;
export type PregnancyRisk = (typeof PREGNANCY_RISKS)[number];

export const PREGNANCY_OUTCOMES = ['delivered', 'miscarriage', 'termination'] as const;
export type PregnancyOutcome = (typeof PREGNANCY_OUTCOMES)[number];

export const OUTCOME_LABEL: Record<PregnancyOutcome, string> = {
  delivered: 'Delivered',
  miscarriage: 'Miscarriage',
  termination: 'Termination',
};

/** After a delivery the patient is marked breastfeeding for this long, unless the doctor ends it. */
export const BREASTFEEDING_MONTHS = 6;

/** A full-term pregnancy from the LMP, in days (40 weeks). */
export const TERM_DAYS = 280;

/** What the gynaecologist records. LMP or a dating-scan EDD is needed (the scan wins). */
export interface PregnancyInput {
  /** ISO date of the last menstrual period. */
  lmp: string | null;
  /** ISO date: EDD from a dating scan. */
  scanEdd: string | null;
  gravida: number;
  para: number;
  living: number;
  abortions: number;
  normalDeliveries: number;
  caesareanDeliveries: number;
  riskFlags: PregnancyRisk[];
  /** With "Other". */
  riskOther: string | null;
}

export interface Pregnancy extends PregnancyInput {
  id: string;
  patientId: string;
  /** Worked out: the scan EDD when given, else Naegele's rule from the LMP. */
  edd: string;
  outcome: PregnancyOutcome | null;
  endedOn: string | null;
  /** Breastfeeding while today is before this date (delivered only); null otherwise. */
  breastfeedingUntil: string | null;
}

/** Body of POST /patients/:id/pregnancies/:pregnancyId/end. */
export interface PregnancyEndInput {
  outcome: PregnancyOutcome;
  /** ISO date, not in the future. */
  endedOn: string;
}

const DAY = 86_400_000;
const parse = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) =>
  Math.round((parse(to).getTime() - parse(from).getTime()) / DAY);

/** Adds calendar months; a day past the month's end becomes its last day (31 Aug + 6 → 28 Feb). */
export function addMonths(date: string, months: number): string {
  const d = parse(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return iso(d);
}

/** Naegele's rule: LMP + 7 days − 3 months + 1 year. */
export function eddFromLmp(lmp: string): string {
  const d = parse(lmp);
  d.setUTCDate(d.getUTCDate() + 7);
  return addMonths(iso(d), 9);
}

export function pregnancyEdd(p: Pick<PregnancyInput, 'lmp' | 'scanEdd'>): string | null {
  if (p.scanEdd) return p.scanEdd;
  return p.lmp ? eddFromLmp(p.lmp) : null;
}

/**
 * Weeks and days of pregnancy on `today`: from the scan EDD when given (280 days before it is
 * day 0), else from the LMP. Null before the pregnancy started.
 */
export function gestation(
  p: Pick<PregnancyInput, 'lmp' | 'scanEdd'>,
  today: string,
): { weeks: number; days: number } | null {
  const total = p.scanEdd
    ? TERM_DAYS - daysBetween(today, p.scanEdd)
    : p.lmp
      ? daysBetween(p.lmp, today)
      : null;
  if (total === null || total < 0) return null;
  return { weeks: Math.floor(total / 7), days: total % 7 };
}

export const gestationText = (g: { weeks: number; days: number }) => `${g.weeks} w ${g.days} d`;

export type PregnancyState = 'pregnant' | 'breastfeeding';

/**
 * Which pregnancy, if any, applies on `date`: an ongoing one (or one that ended after `date`)
 * that had started by then, or a delivery still within its breastfeeding time.
 */
export function pregnancyOn(
  list: Pregnancy[],
  date: string,
): { state: PregnancyState; pregnancy: Pregnancy } | null {
  for (const p of list) {
    const start = p.scanEdd ? iso(new Date(parse(p.scanEdd).getTime() - TERM_DAYS * DAY)) : p.lmp;
    const ended = p.endedOn !== null && p.endedOn <= date;
    if (!ended && start !== null && start <= date) return { state: 'pregnant', pregnancy: p };
  }
  for (const p of list) {
    if (p.outcome === 'delivered' && p.endedOn && p.breastfeedingUntil) {
      if (p.endedOn <= date && date < p.breastfeedingUntil) return { state: 'breastfeeding', pregnancy: p };
    }
  }
  return null;
}

/** The banner every doctor sees: "Pregnant · 24 w 3 d" or "Breastfeeding". */
export function pregnancyBanner(
  s: { state: PregnancyState; pregnancy: Pregnancy } | null,
  today: string,
): string | null {
  if (!s) return null;
  if (s.state === 'breastfeeding') return 'Breastfeeding';
  const g = gestation(s.pregnancy, today);
  return g ? `Pregnant · ${gestationText(g)}` : 'Pregnant';
}

/** "G2 P1 L1 A0" */
export const gpla = (p: Pick<PregnancyInput, 'gravida' | 'para' | 'living' | 'abortions'>) =>
  `G${p.gravida} P${p.para} L${p.living} A${p.abortions}`;

export function riskText(p: Pick<PregnancyInput, 'riskFlags' | 'riskOther'>): string | null {
  const flags = p.riskFlags.map((f) => (f === 'Other' && p.riskOther?.trim() ? p.riskOther.trim() : f));
  return flags.length ? flags.join(', ') : null;
}

/** The printed line, for every specialty: "Pregnant · 24 w 3 d · EDD 12 Mar 2027 · G2 P1 L1 A0 · Risk: Anaemia". */
export function pregnancyLine(
  s: { state: PregnancyState; pregnancy: Pregnancy } | null,
  date: string,
): string | null {
  if (!s) return null;
  const p = s.pregnancy;
  if (s.state === 'breastfeeding') return `Breastfeeding · delivered ${shortDate(p.endedOn!, true)}`;
  const risk = riskText(p);
  return [pregnancyBanner(s, date), `EDD ${shortDate(p.edd, true)}`, gpla(p), risk ? `Risk: ${risk}` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Gentle checks on the counts, for the form. Warn only: the doctor decides.
 * Gravida includes this pregnancy, so para + abortions is at most gravida − 1.
 */
export function gplaWarnings(
  p: Pick<PregnancyInput, 'gravida' | 'para' | 'abortions' | 'normalDeliveries' | 'caesareanDeliveries'>,
): string[] {
  const out: string[] = [];
  if (p.gravida < 1) out.push('Gravida counts this pregnancy, so it is at least 1');
  if (p.para + p.abortions > p.gravida - 1) out.push('Para + abortions is more than gravida − 1');
  if (p.normalDeliveries + p.caesareanDeliveries !== p.para)
    out.push('Normal + caesarean deliveries differ from para');
  return out;
}

/** "Previous caesarean" goes with a caesarean count; offered, never added by itself. */
export function suggestedRisks(
  p: Pick<PregnancyInput, 'caesareanDeliveries' | 'riskFlags'>,
): PregnancyRisk[] {
  return p.caesareanDeliveries > 0 && !p.riskFlags.includes('Previous caesarean')
    ? ['Previous caesarean']
    : [];
}
