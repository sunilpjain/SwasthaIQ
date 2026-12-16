/**
 * DIG-116: a patient's age from their date of birth, when the clinic has one. Children need months
 * ("9 mo"), not whole years; adults without a date of birth keep the age in years they gave.
 * Dates are calendar dates (YYYY-MM-DD) in India time.
 */
import { IST_OFFSET_MS } from './note/time';
import type { Sex } from './index';

export const DOB_MAX_YEARS = 120;

/** Today's date in India, YYYY-MM-DD. */
export function istToday(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar date in YYYY-MM-DD (so 2025-02-30 is not), else null. */
function parts(iso: string): [number, number, number] | null {
  const m = ISO_DATE.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return [y, mo, d];
}

export function isIsoDate(iso: string): boolean {
  return parts(iso) !== null;
}

/** Whole months and days from birth to today; a month counts once its day-of-month is reached. */
export function ageSince(dob: string, today: string): { months: number; days: number } {
  const b = parts(dob);
  const t = parts(today);
  if (!b || !t) return { months: 0, days: 0 };
  let months = (t[0] - b[0]) * 12 + (t[1] - b[1]);
  if (t[2] < b[2]) months -= 1;
  if (months < 0) return { months: 0, days: 0 };
  // Days since the last "month birthday" (clamped for 31st-of-month births in short months).
  const anchorMonth = b[1] - 1 + months;
  const lastDay = new Date(Date.UTC(b[0], anchorMonth + 1, 0)).getUTCDate();
  const anchor = Date.UTC(b[0], anchorMonth, Math.min(b[2], lastDay));
  const days = Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - anchor) / 86_400_000);
  return { months, days: Math.max(0, days) };
}

export function ageYearsFrom(dob: string, today: string): number {
  return Math.floor(ageSince(dob, today).months / 12);
}

export interface PatientAge {
  ageYears: number;
  dateOfBirth: string | null;
}

/**
 * How the age is shown. With a date of birth: "12 d" under a month, "9 mo" under 2 years,
 * "3 y 4 mo" from 2 to 5 years, then whole years ("47"). Without one: the years as given.
 */
export function ageLabel(p: PatientAge, today: string = istToday()): string {
  if (!p.dateOfBirth || !isIsoDate(p.dateOfBirth)) return String(p.ageYears);
  const { months, days } = ageSince(p.dateOfBirth, today);
  if (months < 1) return `${days} d`;
  if (months < 24) return `${months} mo`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y < 5) return m ? `${y} y ${m} mo` : `${y} y`;
  return String(y);
}

/** "9 mo F", "47 M": the age and sex shown next to a patient's name. */
export function ageSex(p: PatientAge & { sex: Sex }, today: string = istToday()): string {
  return `${ageLabel(p, today)} ${p.sex}`;
}

/** "DD/MM/YYYY" (or "-" / "." between) as typed on the phone → YYYY-MM-DD, else null. */
export function dobFromTyped(text: string): string | null {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(text);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return isIsoDate(iso) ? iso : null;
}

/** What is wrong with a date of birth (YYYY-MM-DD), or null when it can be saved. */
export function dobProblem(iso: string, today: string = istToday()): string | null {
  if (!isIsoDate(iso)) return 'not a real date';
  if (iso > today) return 'is in the future';
  const [y, m, d] = parts(today)!;
  const oldest = `${String(y - DOB_MAX_YEARS).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (iso < oldest) return `is more than ${DOB_MAX_YEARS} years ago`;
  return null;
}
