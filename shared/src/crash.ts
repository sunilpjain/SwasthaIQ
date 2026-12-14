/**
 * DIG-45: our own crash reporting, kept in India (Sunil, 14 Dec: no Sentry). The app reports
 * crashes, other unhandled errors and freezes; the API records its own unhandled errors. Reports
 * carry ids, the screen's route, the app version, the error's name, a scrubbed message and code
 * locations only: never patient data. Native crashes come from Play Console's Android vitals.
 */

/** crash: the app had to stop; error: an unhandled error it survived; freeze: no response for a while. */
export const CRASH_KINDS = ['crash', 'error', 'freeze'] as const;
export type CrashKind = (typeof CRASH_KINDS)[number];

/** A freeze is reported when the app doesn't respond for at least this long. */
export const FREEZE_MS = 5000;
export const CRASH_MESSAGE_MAX = 300;
export const CRASH_FRAMES_MAX = 10;
export const CRASH_FRAME_MAX = 160;
export const CRASH_NAME_MAX = 60;
export const CRASH_REPORTS_MAX = 20;

export interface CrashReport {
  /** Made on the phone, so a report sent twice is stored once. */
  id: string;
  kind: CrashKind;
  /** Phone time (ISO 8601). */
  at: string;
  /** The app session it happened in (see the app.session usage event). */
  sessionId: string;
  /** Route path, e.g. "/consult". */
  screen: string;
  appVersion: string;
  /** e.g. "TypeError". */
  name: string;
  /** Scrubbed with scrubCrashText. */
  message: string;
  /** Code locations, top first. */
  frames: string[];
  /** freeze only: how long the app didn't respond. */
  freezeMs?: number;
}

/** POST /crash-reports body. */
export interface CrashReportBatch {
  reports: CrashReport[];
}

/**
 * Takes out anything that could be patient data before a message leaves the phone or is stored:
 * quoted text, e-mail addresses, numbers of 3 or more digits and long words in capitals are
 * replaced; the result is cut to CRASH_MESSAGE_MAX.
 */
export function scrubCrashText(text: string, max = CRASH_MESSAGE_MAX, keepPositions = false): string {
  return (
    text
      .replace(/"[^"]*"|'[^']*'|`[^`]*`|“[^”]*”/g, '"…"')
      .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>')
      // In a stack frame, line and column numbers (after a colon) are code positions, kept.
      .replace(/(:?)(\d{3,})/g, (m, colon: string) => (keepPositions && colon ? m : `${colon}#`))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
  );
}

/** Code locations from a stack, without anything after the location (no values). */
export function stackFrames(stack: string | undefined): string[] {
  if (!stack) return [];
  return stack
    .split('\n')
    .slice(1)
    .map((l) => l.trim().replace(/^at\s+/, ''))
    .filter(Boolean)
    .slice(0, CRASH_FRAMES_MAX)
    .map((l) => scrubCrashText(l, CRASH_FRAME_MAX, true));
}
