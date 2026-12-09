/**
 * DIG-78: the doctor's feedback button, on every screen of the app. A typed note, a short voice
 * note, or both. The voice note is turned into text on the server and the audio is not kept.
 * Feedback is free text: it is never written to logs, Sentry or analytics.
 */

export const FEEDBACK_NOTE_MAX = 2000;
/** Voice notes are at most this long; the app stops recording there. */
export const FEEDBACK_VOICE_MAX_SECONDS = 30;
/** 16 kHz mono 16-bit PCM, as the dictation recorder gives it. */
export const FEEDBACK_VOICE_MAX_BYTES = FEEDBACK_VOICE_MAX_SECONDS * 16000 * 2;
/** Screen names are route paths such as "/consult"; app versions like "1.0.0 (6) · a1b2c3d4". */
export const FEEDBACK_SCREEN_MAX = 80;
export const FEEDBACK_VERSION_MAX = 80;

/** done: text came back; empty: nothing heard; failed: could not be turned into text; none: no voice. */
export type FeedbackVoiceStatus = 'none' | 'done' | 'empty' | 'failed';

/** POST /feedback answer: what was saved, so the doctor sees what was heard. */
export interface FeedbackResult {
  id: string;
  voiceStatus: FeedbackVoiceStatus;
  /** The voice note as text, or null. */
  transcript: string | null;
}

/**
 * DIG-92: optional feedback right after Sign & save. One tap for "Everything worked"; otherwise
 * the areas that didn't work and an optional note (typed or a voice note). One per visit; sending
 * again replaces it.
 */
export const CONSULT_FEEDBACK_AREAS = [
  'dictation',
  'scan',
  'labs',
  'rx',
  'summary',
  'slow',
  'other',
] as const;
export type ConsultFeedbackArea = (typeof CONSULT_FEEDBACK_AREAS)[number];

export const CONSULT_FEEDBACK_AREA_LABEL: Record<ConsultFeedbackArea, string> = {
  dictation: 'Dictation',
  scan: 'Scan / OCR',
  labs: 'Lab reports',
  rx: 'Prescription',
  summary: 'Summary / PDF',
  slow: 'Slow / offline',
  other: 'Other',
};

export type ConsultFeedbackOutcome = 'worked' | 'not_worked';

/** POST /visits/:id/feedback answer. */
export interface ConsultFeedbackResult {
  visitId: string;
  outcome: ConsultFeedbackOutcome;
  areas: ConsultFeedbackArea[];
  voiceStatus: FeedbackVoiceStatus;
  transcript: string | null;
}
