import type { OcrEngine, OcrLine } from '@swasthyaiq/shared';

/**
 * DIG-63: an OCR engine reads the page photos of a scan into lines of text with a confidence
 * each. Page content is never logged; callers log ids, counts and timings only.
 */

export const OCR_ENGINES_TOKEN = Symbol('OCR_ENGINES');

export interface PageImage {
  data: Buffer;
  mediaType: 'image/jpeg' | 'image/png';
}

export interface OcrResult {
  lines: OcrLine[];
  /** For usage_events: pages (Textract) or tokens (vision). */
  units: number;
  unitType: 'pages' | 'tokens';
  /** Token split for an LLM reader (DIG-77: input and output have different prices). */
  inputTokens?: number;
  outputTokens?: number;
  costInr: number;
  model: string;
  ms: number;
}

export interface OcrReader {
  readonly engine: OcrEngine;
  read(pages: PageImage[]): Promise<OcrResult>;
}

/**
 * The engine could not read the pages. permanent: trying again will not help (not configured,
 * the model refused, nothing readable); otherwise the job is retried.
 */
export class OcrError extends Error {
  constructor(
    readonly reason: string,
    readonly permanent: boolean,
  ) {
    super(`scan could not be read: ${reason}`);
  }
}

/** Local runs and tests without AWS: reading is not available. */
export class UnavailableOcrReader implements OcrReader {
  constructor(readonly engine: OcrEngine) {}

  async read(): Promise<OcrResult> {
    throw new OcrError('not_configured', true);
  }
}

/** Keeps a confidence in 0..1 with 3 decimals. */
export function clampConfidence(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
}

/** Mean confidence of the lines, or null when there are none. */
export function meanConfidence(lines: OcrLine[]): number | null {
  if (!lines.length) return null;
  return clampConfidence(lines.reduce((n, l) => n + l.confidence, 0) / lines.length);
}
