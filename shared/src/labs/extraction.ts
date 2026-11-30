/**
 * Lab values read from an uploaded report (DIG-66). Nothing here is final: the doctor confirms,
 * edits or rejects every line on the confirmation screen (DIG-67) before it joins the record.
 */

export type LabFlag = 'H' | 'L';

export interface ExtractedLabValue {
  /** Canonical code from LAB_TESTS, or OTHER (the printed name is kept as free text). */
  code: string;
  /** The test name as printed. */
  printedName: string;
  /** Section heading the row was under, e.g. "LIPID PROFILE"; null when none. */
  section: string | null;
  /** As printed, e.g. "81", "Non-reactive", "2-4". */
  value: string;
  /** The number when the value is a plain number; null otherwise. */
  valueNum: number | null;
  unit: string | null;
  /** Reference range as printed; null when the report prints none. */
  refRange: string | null;
  /** High / Low: as printed, or worked out from the range when the report only marks "*". */
  flag: LabFlag | null;
  /** Outside normal, including qualitative results (Reactive, Positive, ++) that have no H/L. */
  abnormal: boolean;
  /** 0–1. Lower when the row was hard to read, the test is unknown, or the parts disagree. */
  confidence: number;
  /** Short reasons for a lowered confidence, e.g. "flag_range_mismatch". Fixed labels only. */
  checks: string[];
  /** 1-based page of the report. */
  page: number;
}

export interface ExtractedLabReport {
  labName: string | null;
  /** YYYY-MM-DD when the report shows a readable date. */
  reportDate: string | null;
  values: ExtractedLabValue[];
}

/** Below this, the confirmation screen shows the line amber (same threshold as scanned notes). */
export const LAB_CONFIDENCE_REVIEW = 0.85;
