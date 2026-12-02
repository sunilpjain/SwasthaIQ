import {
  LAB_LINE_LIMITS,
  LAB_TEXT_BLOCK_MAX,
  type LabTextBlock,
  flagFromRange,
  isPositiveResult,
  parseLabNumber,
  parseValueRange,
  splitValueUnit,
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
  /** Tables kept as text, as printed (e.g. antibiotic sensitivity). Older reads have none. */
  text_blocks?: { title: string; text: string }[];
}

/** JSON schema for structured outputs. Mirrors RawLabRead. */
export const RAW_LAB_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lab_name', 'report_date', 'rows', 'text_blocks'],
  properties: {
    lab_name: { type: ['string', 'null'] },
    report_date: {
      type: ['string', 'null'],
      description: 'YYYY-MM-DD; the reported date, else the collection date',
    },
    text_blocks: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'text'],
        properties: { title: { type: 'string' }, text: { type: 'string' } },
      },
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
  // Urine reports reuse blood-test words; the heading path says which (2 Dec feedback: "Glucose",
  // "Protein/Albumin" under "ROUTINE URINE ANALYSIS – CHEMICAL EXAMINATION").
  if (section && /urine/i.test(section)) {
    const n = printedName
      .toLowerCase()
      .replace(/[^a-z]+/g, ' ')
      .trim();
    if (code === 'ALB' || n === 'protein' || n === 'albumin' || n === 'protein albumin') return 'U_PROTEIN';
    if (n === 'glucose' || n === 'sugar') return 'U_GLUCOSE';
    if (n === 'wbc' || n === 'wbc pus cells' || n === 'pus cells') return 'U_PUS';
    // Any other blood-test name here is a urine finding ("Red Blood Cells" is not the blood RBC
    // count): kept as written, so it never joins a blood-test trend.
    if (code !== OTHER_LAB_CODE && labTestByCode(code)?.panel !== 'Urine routine') return OTHER_LAB_CODE;
  }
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

/**
 * Labels that only name a part of a test ("Result", "Pattern", "Titre"…). Alone they say nothing,
 * so such a row is named after its section as well: "ANA BY IFA – Pattern" (2 Dec 2026 feedback).
 */
const GENERIC_NAMES = new Set([
  'result',
  'results',
  'value',
  'observed value',
  'finding',
  'findings',
  'pattern',
  'titre',
  'titer',
  'intensity',
  'interpretation',
  'method',
  'remark',
  'remarks',
  'comment',
  'comments',
  'impression',
  'status',
  'grade',
  'index',
]);

const MAIN_VALUE = new Set(['result', 'results', 'value', 'observed value']);
const squashName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** "Result" / "Value": the row holds the test's own value, not one part of it. */
function isMainValue(name: string): boolean {
  return MAIN_VALUE.has(squashName(name));
}

export function isGenericName(name: string): boolean {
  return GENERIC_NAMES.has(squashName(name));
}

/** Text longer than the line limit is cut with "…", so an unedited line always confirms. */
function fit(s: string | null, max: number): string | null {
  return s && s.length > max ? `${s.slice(0, max - 1)}…` : s;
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
  const section = clean(row.section);
  const asPrinted = clean(row.test) ?? '';
  const printedName = section && isGenericName(asPrinted) ? `${section} – ${asPrinted}` : asPrinted;
  // A unit printed inside the value ("1-2 /hpf", "30.0 ml") goes to the unit when none was read.
  const read = clean(row.value) ?? '';
  const split = clean(row.unit) ? { value: read, unit: null } : splitValueUnit(read);
  const value = split.value;
  const unit = clean(row.unit) ?? split.unit;
  const refRange = clean(row.ref_range);
  let code = codeFor(printedName, section);
  // "Result" under a section that is itself one known test (e.g. "GLYCATED HAEMOGLOBIN") is that test.
  if (code === OTHER_LAB_CODE && section && isMainValue(asPrinted)) {
    const bySection = matchLabTestName(section);
    if (bySection !== OTHER_LAB_CODE) code = bySection;
  }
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
    // Words, "2-4", "++": positive results and printed H/L/* count as abnormal; a count printed as
    // a range ("8-10" pus cells against "0-5") is compared with the reference range.
    if (printed === 'H' || printed === 'L') flag = printed;
    else if (parseValueRange(value)) {
      flag = flagFromRange(value, refRange);
      if (flag) checks.push('flag_from_range');
    }
    abnormal = flag !== null || printed === 'mark' || isPositiveResult(value);
    const rangeLike = /^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?$/.test(value);
    if (test && !test.qualitative && !rangeLike) checks.push('value_not_numeric');
  }

  if (test && test.unit && unit && squashUnit(unit) !== squashUnit(test.unit)) checks.push('unit_unusual');

  const penalty = checks.reduce((sum, c) => sum + (c === 'flag_from_range' ? 0 : PENALTY[c]), 0);
  const confidence = Math.round(Math.min(0.99, Math.max(0.05, 0.97 - penalty)) * 1000) / 1000;

  return {
    code,
    printedName: fit(printedName, LAB_LINE_LIMITS.printedName) ?? '',
    section,
    value: fit(value, LAB_LINE_LIMITS.value) ?? '',
    valueNum,
    unit: fit(unit, LAB_LINE_LIMITS.unit),
    refRange: fit(refRange, LAB_LINE_LIMITS.refRange),
    flag,
    abnormal,
    confidence,
    checks,
    page: Number.isInteger(row.page) && row.page > 0 ? row.page : 1,
  };
}

/** A test still being processed ("Urine Culture: In-Progress"): a status, not a result. */
const PENDING =
  /^(in[\s-]?progress|pending|awaited|to follow|under process(ing)?|processing|report awaited)$/i;

/** An antibiotic sensitivity table: kept as text, never as lab values (2 Dec feedback). */
const SENSITIVITY_SECTION = /sensitiv|susceptib|antibiogram|antibiotic|anti-?microbial/i;
const SIR = /^(s|i|r|sdd|sensitive|susceptible|intermediate|resistant|moderately sensitive)\b/i;

/** A row of an antibiotic table that came through as a row: "Amikacin — S (MIC ≤ 2)". */
function asTableLine(r: RawLabRow): string {
  const extra = [clean(r.unit), clean(r.ref_range) ? `(${clean(r.ref_range)})` : null]
    .filter(Boolean)
    .join(' ');
  return `${clean(r.test)} — ${clean(r.value)}${extra ? ` ${extra}` : ''}`;
}

function tidyBlock(b: { title: string; text: string }): LabTextBlock | null {
  const title = clean(b.title) ?? 'Table';
  const text = (b.text ?? '')
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  if (!text) return null;
  return {
    title: title.slice(0, 120),
    text: text.length > LAB_TEXT_BLOCK_MAX ? `${text.slice(0, LAB_TEXT_BLOCK_MAX - 1)}…` : text,
  };
}

/**
 * The whole report. Rows without a test name or value, and pending tests, are dropped. Rows of an
 * antibiotic sensitivity table (S / I / R under a sensitivity heading) are moved into a text block
 * as printed, in case the model returned them as rows.
 */
export function normaliseLabRead(raw: RawLabRead): ExtractedLabReport {
  const kept = raw.rows.filter((r) => clean(r.test) && clean(r.value) && !PENDING.test(clean(r.value) ?? ''));
  const tableRows = kept.filter(
    (r) => SENSITIVITY_SECTION.test(r.section ?? '') && SIR.test(clean(r.value) ?? ''),
  );
  const blocks = (raw.text_blocks ?? []).map(tidyBlock).filter((b): b is LabTextBlock => b !== null);
  if (tableRows.length) {
    const title = clean(tableRows[0]?.section ?? null) ?? 'Antibiotic sensitivity';
    const block = tidyBlock({ title, text: tableRows.map(asTableLine).join('\n') });
    if (block) blocks.push(block);
  }
  return {
    labName: clean(raw.lab_name),
    reportDate: isDate(raw.report_date) ? raw.report_date : null,
    values: kept.filter((r) => !tableRows.includes(r)).map(normaliseRow),
    textBlocks: blocks,
  };
}
