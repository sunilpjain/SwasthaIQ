import type { LabFlag } from './extraction';

/**
 * Reading lab values as labs print them (DIG-66/67): numbers, reference ranges, flags and
 * positive results. Deterministic; shared so the server (reading) and the phone (the doctor's
 * edits) work out H/L the same way.
 */

const NUM = String.raw`\d+(?:\.\d+)?`;

/** "81" → 81, "7,800" → 7800; anything else (ranges, words, "<0.5") → null. */
export function parseLabNumber(value: string): number | null {
  const v = value.trim();
  if (!/^\d{1,3}(?:,\d{2,3})+(?:\.\d+)?$|^\d+(?:\.\d+)?$/.test(v)) return null;
  return Number(v.replace(/,/g, ''));
}

/**
 * Reference ranges as labs print them: "0.3 - 1.2", "70–100", "13.0-17.0", "11 to 14", "< 200",
 * "up to 40", "> 40", "≥ 40", and "7 56" (OCR sometimes drops the dash).
 */
export function parseRefRange(ref: string | null): { low?: number; high?: number } | null {
  if (!ref) return null;
  const r = ref
    .trim()
    .replace(/[[\]()]/g, '')
    .trim();
  let m = new RegExp(`^(${NUM})\\s*(?:-|–|—|to|\\s)\\s*(${NUM})$`, 'i').exec(r);
  if (m) return { low: Number(m[1]), high: Number(m[2]) };
  m = new RegExp(`^(?:<|<=|≤|up\\s*to)\\s*(${NUM})$`, 'i').exec(r);
  if (m) return { high: Number(m[1]) };
  m = new RegExp(`^(?:>|>=|≥)\\s*(${NUM})$`).exec(r);
  if (m) return { low: Number(m[1]) };
  return null;
}

export type PrintedFlag = LabFlag | 'mark' | null;

/** "H", "High", "↑", "HI" → H; "L", "Low", "↓" → L; "*" or any other mark → mark; empty → null. */
export function readPrintedFlag(flag: string | null): PrintedFlag {
  const f = (flag ?? '').trim().toUpperCase();
  if (!f) return null;
  if (['H', 'HIGH', 'HI', '↑', 'H*', '*H'].includes(f)) return 'H';
  if (['L', 'LOW', 'LO', '↓', 'L*', '*L'].includes(f)) return 'L';
  return 'mark';
}

function squash(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9+]/g, '');
}

const POSITIVE_WORDS = new Set(['positive', 'reactive', 'present', 'detected', 'trace']);

/** Qualitative results outside normal: Positive, Reactive, Present, Trace, +, ++, 2+. */
export function isPositiveResult(value: string): boolean {
  const v = squash(value);
  return POSITIVE_WORDS.has(v) || /^\++$/.test(v) || /^\d\+$/.test(v);
}

/** H or L from a number and its printed range; null when inside it or when either can't be read. */
export function flagFromRange(value: string, ref: string | null): LabFlag | null {
  const n = parseLabNumber(value);
  const r = parseRefRange(ref);
  if (n === null || !r) return null;
  if (r.high !== undefined && n > r.high) return 'H';
  if (r.low !== undefined && n < r.low) return 'L';
  return null;
}
