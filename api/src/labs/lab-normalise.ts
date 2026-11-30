import {
  isPositiveResult,
  parseLabNumber,
  parseRefRange,
  readPrintedFlag,
  labTestByCode,
  matchLabTestName,
  OTHER_LAB_CODE,
  type ExtractedLabReport,
  type ExtractedLabValue,
  type LabFlag,
} from '@swasthyaiq/shared';

// Parsing now lives in shared (the phone uses it too); re-exported for the API's callers.
export { isPositiveResult, parseLabNumber, parseRefRange, readPrintedFlag } from '@swasthyaiq/shared';

/**
 * DIG-66: turns what the model read from a lab report (rows as printed) into lab values with a
 * canonical code, number, H/L flag, abnormal mark and confidence. Deterministic code, no AI:
 * the model only transcribes; every judgement here can be unit-tested.
 */

/** What the model returns: one row per printed result, exactly as printed. */
export interface RawLabRow {
  page: number;
  section: string | null;
  test: string;
  value: string;
  unit: string | null;
  ref_range: string | null;
  /** The flag as printed: "H", "L", "High", "↑", "*", … or null. */
  flag: string | null;
  /** The model could not read part of this row with certainty. */
  unclear: boolean;
}

export interface RawLabRead {
  lab_name: string | null;
  report_date: string | null;
  rows: RawLabRow[];
}

/** JSON schema for structured outputs. Mirrors RawLabRead. */
export const RAW_LAB_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lab_name', 'report_date', 'rows'],
  properties: {
    lab_name: { type: ['string', 'null'] },
    report_date: {
      type: ['string', 'null'],
      description: 'YYYY-MM-DD; the reported date, else the collection date',
    },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['page', 'section', 'test', 'value', 'unit', 'ref_range', 'flag', 'unclear'],
        properties: {
          page: { type: 'integer' },
          section: { type: ['string', 'null'] },
          test: { type: 'string' },
          value: { type: 'string' },
          unit: { type: ['string', 'null'] },
          ref_range: { type: ['string', 'null'] },
          flag: { type: ['string', 'null'] },
          unclear: { type: 'boolean' },
        },
      },
    },
  },
} as const;

// ------------------------------------------------------------------ parsing helpers

function squashUnit(u: string): string {
  return u.toLowerCase().replace(/µ|μ/g, 'u').replace(/\s+/g, '');
}

/** Name → code, using the section where the printed name alone points at the wrong test. */
export function codeFor(printedName: string, section: string | null): string {
  let code = matchLabTestName(printedName);
  if (code === OTHER_LAB_CODE) {
    // "Glucose (Fasting)" → try "Glucose" and "Fasting" on their own.
    const m = /^(.*?)\s*\((.*)\)\s*$/.exec(printedName);
    if (m) {
      const outer = matchLabTestName(m[1] ?? '');
      code = outer !== OTHER_LAB_CODE ? outer : matchLabTestName(m[2] ?? '');
    }
  }
  if (section && /urine/i.test(section) && code === 'ALB') return 'U_PROTEIN';
  return code;
}

export function isDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function clean(s: string | null): string | null {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t ? t : null;
}

// ------------------------------------------------------------------ one row

const PENALTY = {
  unclear: 0.35,
  unknown_test: 0.2,
  value_not_numeric: 0.25,
  flag_range_mismatch: 0.25,
  flag_direction_unknown: 0.15,
  range_missing: 0.1,
  unit_unusual: 0.1,
} as const;
type Check = keyof typeof PENALTY | 'flag_from_range';

export function normaliseRow(row: RawLabRow): ExtractedLabValue {
  const printedName = clean(row.test) ?? '';
  const section = clean(row.section);
  const value = clean(row.value) ?? '';
  const unit = clean(row.unit);
  const refRange = clean(row.ref_range);
  const code = codeFor(printedName, section);
  const test = labTestByCode(code);
  const valueNum = parseLabNumber(value);
  const checks: Check[] = [];
  if (row.unclear) checks.push('unclear');
  if (code === OTHER_LAB_CODE) checks.push('unknown_test');

  let flag: LabFlag | null = null;
  let abnormal = false;
  const printed = readPrintedFlag(row.flag);

  if (valueNum !== null) {
    const range = parseRefRange(refRange);
    const fromRange: LabFlag | null =
      range?.high !== undefined && valueNum > range.high
        ? 'H'
        : range?.low !== undefined && valueNum < range.low
          ? 'L'
          : null;
    if (printed === 'H' || printed === 'L') {
      flag = printed;
      if (range && fromRange !== printed) checks.push('flag_range_mismatch');
    } else if (printed === 'mark') {
      flag = fromRange;
      if (!fromRange) checks.push('flag_direction_unknown');
    } else if (fromRange) {
      flag = fromRange;
      checks.push('flag_from_range');
    }
    abnormal = flag !== null || printed === 'mark';
    if (test && !test.qualitative && test.unit && !refRange) checks.push('range_missing');
  } else {
    // Words, "2-4", "++": no H/L; positive results and printed H/L/* still count as abnormal.
    if (printed === 'H' || printed === 'L') flag = printed;
    abnormal = flag !== null || printed === 'mark' || isPositiveResult(value);
    const rangeLike = /^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?$/.test(value);
    if (test && !test.qualitative && !rangeLike) checks.push('value_not_numeric');
  }

  if (test && test.unit && unit && squashUnit(unit) !== squashUnit(test.unit)) checks.push('unit_unusual');

  const penalty = checks.reduce((sum, c) => sum + (c === 'flag_from_range' ? 0 : PENALTY[c]), 0);
  const confidence = Math.round(Math.min(0.99, Math.max(0.05, 0.97 - penalty)) * 1000) / 1000;

  return {
    code,
    printedName,
    section,
    value,
    valueNum,
    unit,
    refRange,
    flag,
    abnormal,
    confidence,
    checks,
    page: Number.isInteger(row.page) && row.page > 0 ? row.page : 1,
  };
}

/** The whole report. Rows without a test name or value are dropped. */
export function normaliseLabRead(raw: RawLabRead): ExtractedLabReport {
  return {
    labName: clean(raw.lab_name),
    reportDate: isDate(raw.report_date) ? raw.report_date : null,
    values: raw.rows.filter((r) => clean(r.test) && clean(r.value)).map(normaliseRow),
  };
}
