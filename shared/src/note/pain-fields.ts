import type { NoteField } from './fields';
import { parseList } from './gastro-fields';

/**
 * DIG-123: pain at each visit, for Orthopaedics, Pain Clinic and General Medicine. The score is
 * the 0–10 numeric rating scale; the rest is optional. Stored as ordinary consult fields
 * ("pain.score"), so it is read-only once signed like any other note field.
 */
export const PAIN_FIELD = {
  score: 'pain.score',
  side: 'pain.side',
  site: 'pain.site',
  character: 'pain.character',
  worseWith: 'pain.worse_with',
} as const;

export const PAIN_FIELD_KEYS: string[] = Object.values(PAIN_FIELD);

export const PAIN_SCORES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] as const;

/** Until DIG-124 gives every body part a side, pain records its own. */
export const PAIN_SIDES = ['Left', 'Right', 'Both'] as const;

/** Tap-to-add chips. DRAFT lists for the doctors to confirm (Sprint 5). */
export const PAIN_SITES = [
  'Neck',
  'Shoulder',
  'Elbow',
  'Wrist / hand',
  'Upper back',
  'Lower back',
  'Hip',
  'Knee',
  'Ankle / foot',
  'Head',
  'Chest',
  'Abdomen',
  // DIG-128: urology (renal colic, retention).
  'Flank / loin',
  'Groin',
  'Suprapubic',
  'Widespread',
] as const;

export const PAIN_CHARACTERS = [
  'Aching',
  'Sharp',
  'Burning',
  'Shooting',
  'Stabbing',
  'Throbbing',
  'Cramping',
  'Tingling / numbness',
] as const;

export const PAIN_WORSE_WITH = [
  'Movement',
  'Walking',
  'Standing',
  'Sitting',
  'Bending',
  'Lifting',
  'Climbing stairs',
  'At night',
  'Morning stiffness',
  'Cold weather',
] as const;

/** A whole number 0–10 ("6", "6/10"), else null. */
export function painScore(value: string | null | undefined): number | null {
  const m = /^\s*(\d{1,2})\s*(?:\/\s*10)?\s*$/.exec(value ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n <= 10 ? n : null;
}

/** "Pain score 0–10" when the text isn't a whole number 0–10. Warns only. */
export function painScoreWarning(value: string): string | null {
  if (!value.trim()) return null;
  return painScore(value) === null ? 'Pain score 0–10' : null;
}

/** "Pain 6/10 · Right knee, hip · Aching · worse with walking"; null when nothing is recorded. */
export function painLine(fields: Record<string, Pick<NoteField, 'value'> | undefined>): string | null {
  const v = (k: string) => fields[k]?.value.trim() ?? '';
  const score = v(PAIN_FIELD.score);
  const sites = v(PAIN_FIELD.site);
  const side = v(PAIN_FIELD.side);
  const where = side && sites ? `${side} ${sites.toLowerCase()}` : side || sites;
  const worse = v(PAIN_FIELD.worseWith);
  const parts = [
    score ? `Pain ${painScore(score) ?? score}/10` : null,
    where || null,
    v(PAIN_FIELD.character) || null,
    worse ? `worse with ${parseList(worse).join(', ').toLowerCase()}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** The patient summary line: "Pain 4/10 (was 7)", "Pain 4/10" for a first score. */
export function painChangeLine(latest: number, previous: number | null): string {
  return previous === null || previous === latest
    ? `Pain ${latest}/10${previous === latest ? ' (same as last visit)' : ''}`
    : `Pain ${latest}/10 (was ${previous})`;
}
