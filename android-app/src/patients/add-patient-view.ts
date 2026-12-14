import type { AddedPatient } from '@swasthyaiq/shared';
import { ageSex, IST_OFFSET_MS } from '@swasthyaiq/shared';
import { istTime, STATUS_LABEL } from '../queue/queue-view';

const SLOT_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * DIG-106: times to offer for today's appointment: the next `count` quarter hours from now that
 * are still today in IST. "Next free" (no time; the API picks the doctor's free slot) comes first
 * in the screen and is not part of this list.
 */
export function timeChoices(now: Date, count = 6): string[] {
  const start = Math.ceil(now.getTime() / SLOT_MS) * SLOT_MS;
  const ist = now.getTime() + IST_OFFSET_MS;
  const endOfDay = ist - (ist % DAY_MS) + DAY_MS - IST_OFFSET_MS;
  const out: string[] = [];
  for (let t = start; t < endOfDay && out.length < count; t += SLOT_MS) out.push(new Date(t).toISOString());
  return out;
}

/** "N3 · 47 M · ···1223" under the name in search results (last 4 phone digits only). */
export function addedSubtitle(a: AddedPatient): string {
  const p = a.patient;
  return [p.token, ageSex(p), p.phone ? `···${p.phone.slice(-4)}` : null].filter(Boolean).join(' · ');
}

/** "In today’s queue · Not arrived · 10:15 am", or null when not booked today. */
export function todayLine(a: AddedPatient): string | null {
  if (!a.today) return null;
  return `In today’s queue · ${STATUS_LABEL[a.today.status]} · ${istTime(a.today.appointmentAt)}`;
}

/** DIG-116: digits typed for a date of birth, shown as DD/MM/YYYY ("0103" → "01/03"). */
export function typedDate(text: string): string {
  const d = text.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}
