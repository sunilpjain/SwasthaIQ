import {
  flagFromRange,
  isPositiveResult,
  LAB_CONFIDENCE_REVIEW,
  labTestByCode,
  matchLabTestName,
  OTHER_LAB_CODE,
  parseLabNumber,
  parseRefRange,
  type LabConfirmInput,
  type LabFlag,
  type LabHistory,
  type PatientReport,
} from '@swasthyaiq/shared';

/**
 * DIG-67: the lines on the lab confirmation screen. The doctor edits, rejects or adds lines;
 * H/L follows the value and range as they are edited (the doctor can still set it), and the
 * screen colours each line: red for outside the range, amber for a reading that needs a look.
 */

export interface ConfirmLine {
  /** Stable key for the list. */
  key: string;
  /** null = added by the doctor. */
  id: string | null;
  code: string;
  printedName: string;
  value: string;
  unit: string;
  refRange: string;
  flag: LabFlag | null;
  rejected: boolean;
  /** As read; 1 for a line the doctor added. */
  confidence: number;
  /** Why the reading needs a look (fixed labels from the server). */
  checks: string[];
  /** The line as read, to tell what the doctor changed. */
  original: {
    printedName: string;
    value: string;
    unit: string;
    refRange: string;
    flag: LabFlag | null;
  } | null;
}

export type LineTone = 'normal' | 'abnormal' | 'review' | 'rejected';

/** Short reasons shown under a line the reading was unsure about. */
export const CHECK_LABELS: Record<string, string> = {
  unclear: 'Hard to read',
  unknown_test: 'Not one of the listed tests',
  value_not_numeric: 'Expected a number',
  flag_range_mismatch: 'Flag does not match the range',
  flag_direction_unknown: 'Marked * — high or low?',
  range_missing: 'No range read',
  unit_unusual: 'Unusual unit',
  flag_from_range: 'Flag worked out from the range',
};

export function linesFromReport(r: PatientReport): ConfirmLine[] {
  return (r.lab?.values ?? []).map((v) => ({
    key: v.id,
    id: v.id,
    code: v.code,
    printedName: v.printedName,
    value: v.value,
    unit: v.unit ?? '',
    refRange: v.refRange ?? '',
    flag: v.flag,
    rejected: false,
    confidence: v.confidence,
    checks: v.checks.filter((c) => c !== 'flag_from_range'),
    original: {
      printedName: v.printedName,
      value: v.value,
      unit: v.unit ?? '',
      refRange: v.refRange ?? '',
      flag: v.flag,
    },
  }));
}

export function newLine(key: string): ConfirmLine {
  return {
    key,
    id: null,
    code: OTHER_LAB_CODE,
    printedName: '',
    value: '',
    unit: '',
    refRange: '',
    flag: null,
    rejected: false,
    confidence: 1,
    checks: [],
    original: null,
  };
}

/** A changed value or range sets H/L from the range again (when both are readable). */
export function editLine(
  line: ConfirmLine,
  patch: Partial<Pick<ConfirmLine, 'printedName' | 'value' | 'unit' | 'refRange'>>,
): ConfirmLine {
  const next = { ...line, ...patch };
  if (patch.printedName !== undefined && line.id === null) next.code = matchLabTestName(patch.printedName);
  // When both the value and the range can be read, the range decides H/L; otherwise (e.g.
  // "Positive", no range) the doctor's flag stays.
  if (
    (patch.value !== undefined || patch.refRange !== undefined) &&
    parseLabNumber(next.value.trim()) !== null &&
    parseRefRange(next.refRange.trim() || null) !== null
  ) {
    next.flag = flagFromRange(next.value.trim(), next.refRange.trim());
  }
  return next;
}

export function isEdited(l: ConfirmLine): boolean {
  if (!l.original) return true;
  const o = l.original;
  return (
    o.printedName !== l.printedName.trim() ||
    o.value !== l.value.trim() ||
    o.unit !== l.unit.trim() ||
    o.refRange !== l.refRange.trim() ||
    o.flag !== l.flag
  );
}

export function isAbnormal(l: ConfirmLine): boolean {
  return l.flag !== null || isPositiveResult(l.value);
}

export function lineTone(l: ConfirmLine): LineTone {
  if (l.rejected) return 'rejected';
  if (isAbnormal(l)) return 'abnormal';
  if (l.confidence < LAB_CONFIDENCE_REVIEW && !isEdited(l)) return 'review';
  return 'normal';
}

/** The line's test as the app knows it, e.g. "ALT (SGPT)"; null for tests outside the list. */
export function testLabel(code: string): string | null {
  return code === OTHER_LAB_CODE ? null : (labTestByCode(code)?.name ?? code);
}

/** What stops confirming: an empty added line or an empty value. null = ready. */
export function problem(lines: ConfirmLine[], reportDate: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) return 'Enter the report date as YYYY-MM-DD.';
  const bad = lines.find((l) => !l.rejected && (!l.printedName.trim() || !l.value.trim()));
  if (bad)
    return 'Every kept line needs a test name and a value. Reject the line instead if it is not wanted.';
  return null;
}

export function toInput(lines: ConfirmLine[], reportDate: string, labName: string): LabConfirmInput {
  return {
    reportDate,
    labName: labName.trim() || null,
    values: lines
      .filter((l) => !(l.id === null && l.rejected))
      .map((l) => ({
        id: l.id,
        code: l.code,
        printedName: l.printedName.trim(),
        value: l.value.trim(),
        unit: l.unit.trim() || null,
        refRange: l.refRange.trim() || null,
        flag: l.flag,
        rejected: l.rejected,
      })),
  };
}

export function confirmLabel(lines: ConfirmLine[]): string {
  const kept = lines.filter((l) => !l.rejected).length;
  const rejected = lines.filter((l) => l.rejected && l.id !== null).length;
  return `Confirm ${kept} value${kept === 1 ? '' : 's'}${rejected ? ` · ${rejected} rejected` : ''}`;
}

/** Points for a sparkline: earlier confirmed results, then this line's value. */
export function sparkPoints(
  history: LabHistory[],
  l: ConfirmLine,
): { value: number; flag: LabFlag | null; current: boolean }[] {
  const earlier = history.find((h) => h.code === l.code)?.points ?? [];
  const now = Number(l.value);
  const points = earlier
    .filter((p) => p.value !== null)
    .map((p) => ({ value: p.value as number, flag: p.flag, current: false }));
  if (!points.length) return [];
  return Number.isFinite(now) && l.value.trim() !== ''
    ? [...points, { value: now, flag: l.flag, current: true }]
    : points;
}
