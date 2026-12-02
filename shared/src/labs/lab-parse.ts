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
 * "up to 40", "> 40", "≥ 40", "7 56" (OCR sometimes drops the dash), and with a unit ("0-5/hpf").
 */
export function parseRefRange(ref: string | null): { low?: number; high?: number } | null {
  if (!ref) return null;
  const r = ref
    .trim()
    .replace(/[[\]()]/g, '')
    // A unit printed with the range: "0-5/hpf", "70 - 100 mg/dL".
    .replace(/\s*\/[a-z]+$|\s+[a-zµμ%][a-z0-9µμ%/.]*$/i, '')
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

const POSITIVE_WORDS = ['positive', 'reactive', 'present', 'detected', 'trace', 'seen'];

/**
 * Qualitative results outside normal: Positive, Reactive, Present, Trace, "PRESENT TRACE", +, ++,
 * 2+. A negation before the word ("Non-reactive", "Not detected", "Not seen") is not positive.
 */
export function isPositiveResult(value: string): boolean {
  const v = squash(value);
  if (/^\++$/.test(v) || /^\d\+$/.test(v)) return true;
  const words = value
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  return words.some(
    (w, i) => POSITIVE_WORDS.includes(w) && !['non', 'not', 'no', 'absent'].includes(words[i - 1] ?? ''),
  );
}

/** "1-2" or "8 - 10": a count printed as a range (cells per field). */
export function parseValueRange(value: string): { low: number; high: number } | null {
  const m = new RegExp(`^(${NUM})\\s*[-–]\\s*(${NUM})$`).exec(value.trim());
  return m ? { low: Number(m[1]), high: Number(m[2]) } : null;
}

/** H or L from a number and its printed range; null when inside it or when either can't be read. */
export function flagFromRange(value: string, ref: string | null): LabFlag | null {
  const r = parseRefRange(ref);
  if (!r) return null;
  // "8-10" pus cells against "0-5": the count's own range decides.
  const n = parseLabNumber(value);
  const span = n === null ? parseValueRange(value) : { low: n, high: n };
  if (!span) return null;
  if (r.high !== undefined && span.high > r.high) return 'H';
  if (r.low !== undefined && span.low < r.low) return 'L';
  return null;
}

/**
 * A unit printed inside the value: "1-2 /hpf" → "1-2" + "/hpf"; "OCCASIONAL /hpf"; "30.0 ml".
 * Word units are split off only after a number, so "PRESENT TRACE" stays whole.
 */
export function splitValueUnit(value: string): { value: string; unit: string | null } {
  const v = value.trim();
  let m = /^(.*\S)\s*(\/[a-z]+)$/i.exec(v);
  if (m) return { value: m[1] ?? v, unit: m[2] ?? null };
  m = new RegExp(
    `^(${NUM}(?:\\s*[-–]\\s*${NUM})?)\\s*(ml|l|mg\\/dl|g\\/dl|u\\/l|iu\\/l|mmol\\/l|%|fl|pg|sec|mm\\/hr)$`,
    'i',
  ).exec(v);
  if (m) return { value: m[1] ?? v, unit: m[2] ?? null };
  return { value: v, unit: null };
}
