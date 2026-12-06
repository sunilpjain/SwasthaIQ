import type { OcrEngine, OcrLine } from '@swasthyaiq/shared';
import { meanConfidence } from './ocr-engine';

/**
 * DIG-63: which engine's reading the doctor sees, by a fixed rule (never a model). Both readings
 * are kept for the comparison either way.
 *
 * 1. Only engines that read at least one line count. None: nothing to show.
 * 2. One: that one.
 * 3. Both: if one read under half as much text (characters) as the other, it missed part of the
 *    page: take the other.
 * 4. Otherwise the higher mean line confidence wins. Within CLOSE of each other, Claude vision
 *    wins, as it keeps whole lines of handwriting and mixed scripts together.
 */

export const COVERAGE_RATIO = 0.5;
export const CLOSE = 0.05;

export interface Candidate {
  engine: OcrEngine;
  lines: OcrLine[];
}

const chars = (lines: OcrLine[]) => lines.reduce((n, l) => n + l.text.replace(/\s/g, '').length, 0);

export function chooseReading(candidates: Candidate[]): OcrEngine | null {
  const usable = candidates.filter((c) => c.lines.length > 0);
  const [a, b] = usable;
  if (!a) return null;
  if (!b) return a.engine;

  const ca = chars(a.lines);
  const cb = chars(b.lines);
  if (ca < cb * COVERAGE_RATIO) return b.engine;
  if (cb < ca * COVERAGE_RATIO) return a.engine;

  const ma = meanConfidence(a.lines) ?? 0;
  const mb = meanConfidence(b.lines) ?? 0;
  if (Math.abs(ma - mb) < CLOSE) {
    return usable.some((c) => c.engine === 'vision') ? 'vision' : a.engine;
  }
  return ma > mb ? a.engine : b.engine;
}
