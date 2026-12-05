import type { ExtractedLabValue, LabFlag, LabTextBlock } from './extraction';

/**
 * Reports uploaded from the phone (DIG-65): lab reports, whose values are read for the doctor to
 * confirm (DIG-66/67), and narrative reports (USG, OGD, CT, OCT…), kept with a short summary.
 */

export const REPORT_KINDS = ['lab_report', 'narrative_report'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/**
 * DIG-62: pages scanned in a consult (a handwritten note, an old record). Kept with the visit
 * whether or not their text is used; reading them comes with DIG-63.
 */
export interface VisitScan {
  id: string;
  patientId: string;
  visitId: string;
  pages: number | null;
  bytes: number;
  createdAt: string;
  createdByName: string;
}

/** What the phone's upload queue can send: a report, or a visit's scanned pages. */
export type UploadKind = ReportKind | 'scan';

/** processing: being read in the background; failed: kept, but the doctor types what's needed. */
export type ReportStatus = 'processing' | 'ready' | 'failed';

/** Limits for one upload (all its pages together). */
export const REPORT_MAX_BYTES = 10 * 1024 * 1024;
export const REPORT_MAX_PAGES = 10;
export const REPORT_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export type ReportMimeType = (typeof REPORT_MIME_TYPES)[number];

/** A lab value as stored: what was read, not yet confirmed until the lab report is. */
export interface ReportLabValue extends ExtractedLabValue {
  id: string;
  /** DIG-67: the doctor changed or typed this line. */
  edited: boolean;
}

export interface ReportLabResult {
  id: string;
  /** The date on the report, or the upload date when none could be read. */
  reportDate: string;
  labName: string | null;
  /** True once the doctor has confirmed the values (DIG-67). */
  confirmed: boolean;
  confirmedAt: string | null;
  values: ReportLabValue[];
  /** Tables kept as text, e.g. antibiotic sensitivity. */
  textBlocks: LabTextBlock[];
}

export interface PatientReport {
  id: string;
  patientId: string;
  /** The visit it was added in; null when added from the patient summary. */
  visitId: string | null;
  kind: ReportKind;
  status: ReportStatus;
  /** Why reading failed (fixed codes, e.g. "refusal", "read_failed"). */
  errorCode: string | null;
  pages: number | null;
  bytes: number;
  createdAt: string;
  createdByName: string;
  /** Narrative reports: a short summary of the findings, as read. */
  summary: string | null;
  /** Narrative reports: e.g. "USG abdomen". */
  reportType: string | null;
  /** YYYY-MM-DD as read from the report. */
  reportDate: string | null;
  /** Lab reports, once read. */
  lab: ReportLabResult | null;
}

/** Messages for a report that could not be read. */
export function reportErrorMessage(code: string | null): string {
  switch (code) {
    case 'not_configured':
      return 'Reading reports is not available on this server.';
    case 'file_missing':
      return 'The file could not be found. Please add the report again.';
    case 'refusal':
    case 'max_tokens':
    case 'no_text':
    case 'read_failed':
    default:
      return 'This report could not be read. The file is saved; enter the values you need by hand.';
  }
}

// ---------------------------------------------------------------- confirming (DIG-67)

/**
 * Longest text kept per lab line (DIG-67). Sized for real reports, whose ranges can list several
 * bands ("Negative: < 0.9, Borderline: 0.9–1.1, Positive: > 1.1"). Reading trims to these, the
 * confirm screen won't type past them, and the API refuses longer kept lines.
 */
export const LAB_LINE_LIMITS = { printedName: 200, value: 200, unit: 40, refRange: 300 } as const;

/** One line as the doctor confirms it. id null = a line the doctor added (missed by the reading). */
export interface LabConfirmLine {
  id: string | null;
  /** Code from LAB_TESTS, or OTHER. */
  code: string;
  printedName: string;
  value: string;
  unit: string | null;
  refRange: string | null;
  flag: LabFlag | null;
  /** Left out of the record. */
  rejected: boolean;
}

/** PUT /reports/:id/lab: every line read from the report, kept or rejected, plus any added. */
export interface LabConfirmInput {
  reportDate: string;
  labName: string | null;
  values: LabConfirmLine[];
}

/** Earlier confirmed results of the tests on a report, for the sparklines. Oldest first. */
export interface LabHistory {
  code: string;
  points: { date: string; value: number | null; text: string; flag: LabFlag | null }[];
}
