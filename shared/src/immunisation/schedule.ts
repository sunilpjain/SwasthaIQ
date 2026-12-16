import type { Sex } from '../index';
import { addMonths } from '../note/pregnancy';
import { IAP_SCHEDULE, type AgeSpec, type ScheduledDose } from './iap-schedule';

/**
 * DIG-120: each dose's status from the date of birth and the doses given. Fixed code with a test
 * table, never AI; it shows what is due and never blocks anything.
 *
 * - given: a current record exists.
 * - upcoming: before the dose's first due day.
 * - due: from the first due day to 4 weeks after the end of its age range.
 * - overdue: later than that, unless the dose is optional (then "due" until the range ends, and
 *   "not needed" after).
 */
export const OVERDUE_AFTER_DAYS = 28;

export type DoseStatus = 'given' | 'due' | 'overdue' | 'upcoming' | 'not-needed';

/** A dose as recorded (API: GET /patients/:id/immunisations). */
export interface ImmunisationRecord {
  id: string;
  patientId: string;
  doseId: string;
  /** YYYY-MM-DD; approximate when given elsewhere. */
  givenOn: string;
  /** Given at another clinic; the date may be approximate. */
  elsewhere: boolean;
  brand: string | null;
  batch: string | null;
  source: 'typed' | 'scanned';
  /** The visit it was recorded in; the record is read-only once that visit is signed. */
  visitId: string | null;
  /** True when that visit is signed: correct it instead of editing it. */
  locked: boolean;
  /** A correction replaces an earlier record; the earlier one is kept. */
  replaces: string | null;
  reason: string | null;
  /** A correction that says the dose was not given after all. */
  removed: boolean;
  recordedBy: string;
  createdAt: string;
}

export interface DoseRow {
  dose: ScheduledDose;
  status: DoseStatus;
  /** The first due day, YYYY-MM-DD; null when it waits on another dose. */
  dueOn: string | null;
  record: ImmunisationRecord | null;
}

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const day = (s: string) => Date.parse(`${s}T00:00:00Z`);

/** The date a child reaches an age. */
export function ageDate(dob: string, [n, unit]: AgeSpec): string {
  if (unit === 'w') return iso(day(dob) + n * 7 * 86_400_000);
  return addMonths(dob, unit === 'y' ? n * 12 : n);
}

/** The records that count: corrections replace what they correct, and a "removed" one hides it. */
export function currentRecords(records: ImmunisationRecord[]): Map<string, ImmunisationRecord> {
  const replaced = new Set(records.map((r) => r.replaces).filter((x): x is string => !!x));
  const out = new Map<string, ImmunisationRecord>();
  for (const r of [...records].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (replaced.has(r.id)) continue;
    if (r.removed) out.delete(r.doseId);
    else out.set(r.doseId, r);
  }
  return out;
}

/** Every dose for this child with its status on `today`. Sex O sees every dose. */
export function doseRows(
  child: { sex: Sex; dateOfBirth: string },
  records: ImmunisationRecord[],
  today: string,
): DoseRow[] {
  const given = currentRecords(records);
  return IAP_SCHEDULE.filter((d) => !d.sex || child.sex === 'O' || d.sex === child.sex).map((dose) => {
    const record = given.get(dose.id) ?? null;
    let from: string | null = ageDate(child.dateOfBirth, dose.from);
    let to: string | null = ageDate(child.dateOfBirth, dose.to);
    if (dose.after) {
      const prev = given.get(dose.after.dose);
      from = prev ? addMonths(prev.givenOn, dose.after.months) : null;
      to = from;
      // Before the age range starts it still waits for the age.
      const ageFrom = ageDate(child.dateOfBirth, dose.from);
      if (from && from < ageFrom) from = ageFrom;
    }
    let status: DoseStatus;
    if (record) status = 'given';
    else if (!from || today < from) status = 'upcoming';
    else if (dose.optional) status = to && today > to ? 'not-needed' : 'due';
    else status = today > iso(day(to!) + OVERDUE_AFTER_DAYS * 86_400_000) ? 'overdue' : 'due';
    return { dose, status, dueOn: from, record };
  });
}

export interface ImmunisationSummary {
  overdue: number;
  due: number;
  /** The next first-due day after today among doses not yet given. */
  nextDue: string | null;
}

export function immunisationSummary(rows: DoseRow[], today: string): ImmunisationSummary {
  const next = rows
    .filter((r) => r.status === 'upcoming' && r.dueOn && r.dueOn > today)
    .map((r) => r.dueOn!)
    .sort()[0];
  return {
    overdue: rows.filter((r) => r.status === 'overdue').length,
    due: rows.filter((r) => r.status === 'due').length,
    nextDue: next ?? null,
  };
}

/** "2 overdue · 1 due · next due 14 Jan 2027"; "Up to date" when nothing is due. */
export function immunisationLine(s: ImmunisationSummary, date: (iso: string) => string): string {
  const parts = [
    s.overdue ? `${s.overdue} overdue` : null,
    s.due ? `${s.due} due` : null,
    s.nextDue ? `next due ${date(s.nextDue)}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Up to date';
}

/** The print section's lines: "Overdue: MMR-1 (due 1 Oct 2026)". */
export function vaccinesDueLines(rows: DoseRow[], date: (iso: string) => string): string[] {
  return rows
    .filter((r) => r.status === 'overdue' || r.status === 'due')
    .map((r) => `${r.status === 'overdue' ? 'Overdue' : 'Due'}: ${r.dose.label} (from ${date(r.dueOn!)})`);
}

/** Body of POST /patients/:id/immunisations and PUT …/:recordId. */
export interface ImmunisationInput {
  doseId: string;
  givenOn: string;
  elsewhere: boolean;
  brand?: string | null;
  batch?: string | null;
  /** 'scanned' only after the doctor confirmed it from a vaccination card. */
  source?: 'typed' | 'scanned';
  visitId?: string | null;
}

/** Body of POST /patients/:id/immunisations/:recordId/correct, for a locked record. */
export interface ImmunisationCorrection {
  reason: string;
  /** Leave out with `removed: true` when the dose was not given. */
  givenOn?: string;
  removed?: boolean;
  brand?: string | null;
  batch?: string | null;
}

export const DOSE_IDS = new Set(IAP_SCHEDULE.map((d) => d.id));
