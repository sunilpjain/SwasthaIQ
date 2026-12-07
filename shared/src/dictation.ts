/**
 * Live dictation (DIG-56/57). The phone streams 16 kHz mono 16-bit PCM over the authenticated
 * WebSocket at /ws; the server relays it to the speech engine (Sarvam) and streams the text back.
 * The phone never holds the speech API key. Audio is not stored.
 *
 * Every message is JSON: { event, data }.
 */

export const DICTATION_SAMPLE_RATE = 16000;
/** The phone sends one chunk every 100 ms (3,200 bytes of PCM). */
export const DICTATION_CHUNK_MS = 100;
/**
 * Largest chunk the server accepts: 0.5 s of audio. Sarvam's fast stream refuses bigger frames
 * (chunk_too_large) and drops them. Catching up after a reconnect sends 100 ms chunks too.
 */
export const DICTATION_MAX_CHUNK_BYTES = DICTATION_SAMPLE_RATE;
/** Longest dictation, all pauses and reconnects together. */
export const DICTATION_MAX_SECONDS = 20 * 60;

// ---------------------------------------------------------------- phone → server

/** Start a new dictation for a draft visit, or continue one after a pause or reconnect. */
export interface DictationStartData {
  visitId: string;
  /** Set to continue an earlier dictation of the same visit. */
  dictationId?: string;
}

/** One chunk of PCM, base64. */
export interface DictationAudioData {
  audio: string;
}

export type DictationClientEvent =
  | { event: 'dictation.start'; data: DictationStartData }
  | { event: 'dictation.audio'; data: DictationAudioData }
  /** Ends the current engine session; the dictation stays open to resume. */
  | { event: 'dictation.pause'; data: Record<string, never> }
  /** Ends the dictation. */
  | { event: 'dictation.stop'; data: Record<string, never> };

// ---------------------------------------------------------------- server → phone

export interface DictationSegment {
  /** 1-based, in speaking order across pauses and reconnects. */
  seq: number;
  text: string;
  /** e.g. "hi-IN", as detected by the engine; null when unknown. */
  language: string | null;
}

export interface DictationStartedData {
  dictationId: string;
  /** Segments already saved (non-empty when continuing). */
  segments: DictationSegment[];
  audioSeconds: number;
}

/** The utterance being spoken now; replaced by the next partial and cleared by its final. */
export interface DictationPartialData {
  dictationId: string;
  text: string;
  language: string | null;
}

export type DictationFinalData = DictationSegment & { dictationId: string };

export interface DictationEndedData {
  dictationId: string;
  audioSeconds: number;
}

/** Fixed codes only; never engine text or clinical content. */
export type DictationErrorCode =
  | 'invalid_input'
  | 'not_found'
  | 'not_your_visit'
  | 'visit_signed'
  | 'not_started'
  | 'not_configured'
  | 'engine_failed'
  | 'too_long';

export interface DictationErrorData {
  code: DictationErrorCode;
  message: string;
  /** True when the dictation can't go on (e.g. too long); false when retrying may work. */
  fatal: boolean;
}

export type DictationServerEvent =
  | { event: 'dictation.started'; data: DictationStartedData }
  | { event: 'dictation.partial'; data: DictationPartialData }
  | { event: 'dictation.final'; data: DictationFinalData }
  | { event: 'dictation.paused'; data: DictationEndedData }
  | { event: 'dictation.stopped'; data: DictationEndedData }
  | { event: 'dictation.error'; data: DictationErrorData };

// ---------------------------------------------------------------- stored dictations

/** GET /visits/:id/dictations. */
/** DIG-60: the consult page a dictation was made on: Consult, or Orders & Rx. */
export const DICTATION_SECTIONS = ['history', 'orders'] as const;
export type DictationSection = (typeof DICTATION_SECTIONS)[number];

export interface Dictation {
  id: string;
  visitId: string;
  /** DIG-60: each page lists its own dictations. */
  section: DictationSection;
  status: 'open' | 'stopped';
  audioSeconds: number;
  createdAt: string;
  stoppedAt: string | null;
  segments: DictationSegment[];
  /**
   * DIG-59: after Stop the transcript is split into proposals for the note. pending: still
   * working; done: proposals are waiting for review; empty: nothing to propose; failed: use the
   * transcript itself. Null while the dictation is open.
   */
  structureStatus: StructureStatus | null;
}

export type StructureStatus = 'pending' | 'done' | 'empty' | 'failed';

/** The transcript as one text, segments in order. */
export function dictationText(segments: readonly Pick<DictationSegment, 'text'>[]): string {
  return segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ');
}

/** Adds a transcript to the end of a field's text (a new paragraph when the field has text). */
export function appendTranscript(current: string, transcript: string): string {
  const t = transcript.trim();
  if (!t) return current;
  const c = current.trimEnd();
  return c ? `${c}\n\n${t}` : t;
}

/** "1 min 05 s", "42 s". */
export function formatAudioDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

const LANGUAGE_NAMES: Record<string, string> = {
  'en-IN': 'English',
  'hi-IN': 'Hindi',
  'mr-IN': 'Marathi',
  'gu-IN': 'Gujarati',
};

/** The languages detected in a dictation, in order of first use, e.g. ["Marathi", "English"]. */
export function dictationLanguages(segments: readonly Pick<DictationSegment, 'language'>[]): string[] {
  const out: string[] = [];
  for (const s of segments) {
    if (!s.language) continue;
    const name = LANGUAGE_NAMES[s.language] ?? s.language;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}
