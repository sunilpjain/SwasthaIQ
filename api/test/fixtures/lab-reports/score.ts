import type { ExtractedLabReport, ExtractedLabValue } from '@swasthyaiq/shared';
import type { AnswerKeyReport, AnswerKeyValue } from './reports';

/**
 * DIG-66: compares an extraction with the answer key (DIG-68). Used by the benchmark script and
 * the unit tests. Text is compared ignoring case, spaces and dash style; numbers exactly.
 */

export interface FieldMiss {
  key: string;
  /** A wrong code shows up as one missing and one extra row, since rows are matched by code. */
  field: 'value' | 'unit' | 'ref' | 'flag' | 'abnormal';
  expected: string;
  actual: string;
}

export interface ReportScore {
  id: string;
  expected: number;
  found: number;
  /** Rows the extraction returned that the answer key doesn't have. */
  extra: string[];
  missing: string[];
  correct: { value: number; unit: number; ref: number; flag: number; abnormal: number };
  /** Every field of the row right. */
  rowsAllRight: number;
  misses: FieldMiss[];
  labName: boolean;
  reportDate: boolean;
}

const squash = (s: string | null | undefined) =>
  (s ?? '').toLowerCase().replace(/µ|μ/g, 'u').replace(/[–—]/g, '-').replace(/\s+/g, '');

/** Matching key: the code, or OTHER plus the printed name for tests outside the list. */
function keyOf(v: { code: string; printedName: string }): string {
  return v.code === 'OTHER' ? `OTHER:${squash(v.printedName).replace(/[^a-z0-9]/g, '')}` : v.code;
}

export function scoreReport(expected: AnswerKeyReport, actual: ExtractedLabReport): ReportScore {
  const got = new Map<string, ExtractedLabValue>();
  for (const v of actual.values) if (!got.has(keyOf(v))) got.set(keyOf(v), v);
  const want = new Map<string, AnswerKeyValue>(expected.values.map((v) => [keyOf(v), v]));

  const score: ReportScore = {
    id: expected.id,
    expected: expected.values.length,
    found: 0,
    extra: [...got.keys()].filter((k) => !want.has(k)),
    missing: [],
    correct: { value: 0, unit: 0, ref: 0, flag: 0, abnormal: 0 },
    rowsAllRight: 0,
    misses: [],
    labName: squash(actual.labName).includes(squash(expected.labName)),
    reportDate: actual.reportDate === expected.reportDate,
  };

  for (const [key, e] of want) {
    const a = got.get(key);
    if (!a) {
      score.missing.push(key);
      continue;
    }
    score.found += 1;
    const checks: [FieldMiss['field'], string | null, string | null][] = [
      ['value', squash(e.value), squash(a.value)],
      ['unit', squash(e.unit), squash(a.unit)],
      ['ref', squash(e.ref), squash(a.refRange)],
      ['flag', e.flag ?? '', a.flag ?? ''],
      ['abnormal', String(e.abnormal), String(a.abnormal)],
    ];
    let allRight = true;
    for (const [field, ev, av] of checks) {
      if (ev === av) {
        score.correct[field] += 1;
      } else {
        allRight = false;
        score.misses.push({ key, field, expected: ev ?? '', actual: av ?? '' });
      }
    }
    if (allRight) score.rowsAllRight += 1;
  }
  return score;
}
