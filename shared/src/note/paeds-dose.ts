import type { Medicine, RxLineInput } from '../index';
import { dosesPerDay } from './rx-lines';

/**
 * DIG-122: weight-based dose check for children (under 18). Fixed code with a test table, never
 * AI; it warns and never blocks, and signing past a warning is logged as an override (DIG-71).
 * The ranges live with each catalogue medicine and are a DRAFT for the paediatrician to confirm.
 */
export interface PaedsDose {
  /** Usual range in mg per kg per day. */
  mgPerKgDay: [min: number, max: number];
  /** The most in one dose, and in a day, whatever the weight. */
  maxSingleMg: number;
  maxDailyMg: number;
}

/** A weight counts for 30 days. */
export const DOSE_WEIGHT_DAYS = 30;

/** mg in one ml of a liquid ("250 mg/5 ml" → 50, "100 mg/ml" → 100); null for tablets. */
export function mgPerMl(strength: string): number | null {
  // Combinations are dosed by the first medicine ("200 mg + 28.5 mg/5 ml" → 40).
  const m = /^\s*(\d+(?:\.\d+)?)\s*mg\b.*?\/\s*(\d+(?:\.\d+)?)?\s*ml\b/i.exec(strength);
  if (!m) return null;
  return Number(m[1]) / Number(m[2] ?? 1);
}

/** mg in one tablet or capsule ("500 mg" → 500). */
function mgPerUnit(strength: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*mg\b/i.exec(strength);
  return m && !/\/\s*\d*\s*ml/i.test(strength) ? Number(m[1]) : null;
}

const NUM = String.raw`(\d+(?:\.\d+)?|½)`;
const num = (s: string) => (s === '½' ? 0.5 : Number(s));

/**
 * mg in one dose of a line: "5 ml" of a liquid, "250 mg", or "1" / "½" tablet. Null when the dose
 * can't be read that way (drops counted in drops, "1 sachet", free text).
 */
export function mgPerDose(l: Pick<RxLineInput, 'dose' | 'form'>, strength: string): number | null {
  const dose = l.dose.trim().toLowerCase();
  let m = new RegExp(`^${NUM}\\s*mg$`).exec(dose);
  if (m) return num(m[1]!);
  m = new RegExp(`^${NUM}\\s*ml$`).exec(dose);
  const perMl = mgPerMl(strength);
  if (m) return perMl === null ? null : num(m[1]!) * perMl;
  m = new RegExp(`^${NUM}$`).exec(dose);
  const perUnit = mgPerUnit(strength);
  if (m && /tablet|capsule/i.test(l.form) && perUnit !== null) return num(m[1]!) * perUnit;
  return null;
}

/** The weight for the check: this visit's, else the latest within 30 days before the visit. */
export function doseWeight(
  noteWeight: string | undefined,
  recorded: { date: string; weightKg: number | null }[],
  visitDate: string,
): number | null {
  const now = Number(noteWeight);
  if (noteWeight && Number.isFinite(now) && now > 0) return now;
  const from = Date.parse(`${visitDate}T00:00:00Z`) - DOSE_WEIGHT_DAYS * 86_400_000;
  const recent = recorded
    .filter((r) => r.weightKg && r.date <= visitDate && Date.parse(`${r.date}T00:00:00Z`) >= from)
    .sort((a, b) => b.date.localeCompare(a.date));
  return recent[0]?.weightKg ?? null;
}

export type DoseRule = 'dose:max-single' | 'dose:max-daily' | 'dose:high' | 'dose:low';

export interface DoseCheck {
  /** Under the Rx line: "≈ 45 mg/kg/day (usual 30–60) for 12 kg", or what is missing. */
  note: string;
  warning: { rule: DoseRule; text: string } | null;
}

const round = (n: number) => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n));
const kg = (w: number) => `${round(w)} kg`;

/**
 * The check for one Rx line of a child. Null when the medicine has no paediatric dose range (or
 * isn't from the catalogue). `weightKg` null: "add weight to check the dose".
 */
export function paedsDoseCheck(
  l: Pick<RxLineInput, 'dose' | 'form' | 'frequency' | 'medicineGeneric'>,
  m: Pick<Medicine, 'strength' | 'paedsDose'> | undefined,
  weightKg: number | null,
): DoseCheck | null {
  const range = m?.paedsDose;
  if (!m || !range) return null;
  if (!weightKg) return { note: 'Add weight to check the dose', warning: null };
  const mg = mgPerDose(l, m.strength);
  if (mg === null)
    return { note: 'Write the dose in ml or mg to check it against the weight', warning: null };
  const [min, max] = range.mgPerKgDay;
  const name = l.medicineGeneric.charAt(0).toUpperCase() + l.medicineGeneric.slice(1);
  const perDay = dosesPerDay(l.frequency);
  // "2-0-0-2" gives two doses at a time.
  const atOnce = perDay === null ? 1 : Math.max(...l.frequency.split('-').map(Number));
  const largest = mg * atOnce;
  const single =
    largest > range.maxSingleMg
      ? {
          rule: 'dose:max-single' as const,
          text: `${name}: ${round(largest)} mg a dose is above the maximum ${range.maxSingleMg} mg.`,
        }
      : null;
  if (perDay === null) {
    // SOS or free text: only the single dose can be checked.
    return { note: `≈ ${round(mg / weightKg)} mg/kg a dose for ${kg(weightKg)}`, warning: single };
  }
  const daily = mg * perDay;
  const perKg = round(daily / weightKg);
  const note = `≈ ${perKg} mg/kg/day (usual ${min}–${max}) for ${kg(weightKg)}`;
  if (single) return { note, warning: single };
  if (daily > range.maxDailyMg) {
    return {
      note,
      warning: {
        rule: 'dose:max-daily',
        text: `${name}: ${round(daily)} mg a day is above the maximum ${range.maxDailyMg} mg.`,
      },
    };
  }
  if (perKg > max) {
    return {
      note,
      warning: { rule: 'dose:high', text: `${name}: ${perKg} mg/kg/day is above the usual ${min}–${max}.` },
    };
  }
  if (perKg < min) {
    return {
      note,
      warning: { rule: 'dose:low', text: `${name}: ${perKg} mg/kg/day is below the usual ${min}–${max}.` },
    };
  }
  return { note, warning: null };
}

/** Quick ml amounts for liquids (DIG-122): syrups and suspensions, and drops. */
export function mlDoseChips(form: string): string[] {
  if (/drops/i.test(form) && !/eye|ear|nasal/i.test(form)) return ['0.5 ml', '0.6 ml', '1 ml', '1.5 ml'];
  if (/syrup|suspension|oral solution|liquid/i.test(form)) return ['2.5 ml', '5 ml', '7.5 ml', '10 ml'];
  return [];
}
