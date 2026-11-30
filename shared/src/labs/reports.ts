import type { ExtractedLabValue } from './extraction';

/**
 * Reports uploaded from the phone (DIG-65): lab reports, whose values are read for the doctor to
 * confirm (DIG-66/67), and narrative reports (USG, OGD, CT, OCT…), kept with a short summary.
 */

export const REPORT_KINDS = ['lab_report', 'narrative_report'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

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
}

export interface ReportLabResult {
  id: string;
  /** The date on the report, or the upload date when none could be read. */
  reportDate: string;
  labName: string | null;
  /** True once the doctor has confirmed the values (DIG-67). */
  confirmed: boolean;
  values: ReportLabValue[];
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
