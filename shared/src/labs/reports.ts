import type { ExtractedLabValue, LabFlag, LabTextBlock } from './extraction';
import type { StructureStatus } from '../dictation';

/**
 * Reports uploaded from the phone (DIG-65): lab reports, whose values are read for the doctor to
 * confirm (DIG-66/67), and narrative reports (USG, OGD, CT, OCT…), kept with a short summary.
 */

export const REPORT_KINDS = ['lab_report', 'narrative_report'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/**
 * DIG-62: pages scanned in a consult (a handwritten note, an old record). Kept with the visit
 * whether or not their text is used. DIG-63: read in the background by OCR.
 */
export interface VisitScan {
  id: string;
  patientId: string;
  visitId: string;
  pages: number | null;
  bytes: number;
  createdAt: string;
  createdByName: string;
  /** DIG-63: processing = being read; failed = kept, but the text could not be read. */
  status: ReportStatus;
  /** Why reading failed (fixed codes, see scanErrorMessage). */
  errorCode: string | null;
  /** The engine whose reading is shown; null until read (and for scans kept before DIG-63). */
  engine: OcrEngine | null;
  /** Lines read by that engine; null until read. */
  lines: number | null;
  /**
   * DIG-64: the lines read, structured into values for the doctor to review (pending, done,
   * empty, failed); null when not structured (not read yet, or added after signing).
   */
  structureStatus: StructureStatus | null;
}

// ---------------------------------------------------------------- reading scans (DIG-63)

/** The two OCR engines compared on every scan: AWS Textract, and Claude vision on Bedrock. */
export const OCR_ENGINES = ['textract', 'vision'] as const;
export type OcrEngine = (typeof OCR_ENGINES)[number];

/** Admin switch: run both engines (default) or force one. */
export const OCR_ENGINE_SETTINGS = ['both', ...OCR_ENGINES] as const;
export type OcrEngineSetting = (typeof OCR_ENGINE_SETTINGS)[number];

/** GET / PUT /admin/settings/ocr-engine. */
export interface OcrEngineConfig {
  engine: OcrEngineSetting;
}

export const OCR_ENGINE_LABEL: Record<OcrEngine, string> = {
  textract: 'Textract',
  vision: 'Claude vision',
};

/** One line of text read from a page, in reading order. confidence is 0 to 1. */
export interface OcrLine {
  page: number;
  text: string;
  confidence: number;
}

/** Lines below this confidence are marked for the doctor to check. */
export const OCR_CONFIDENCE_REVIEW = 0.8;

/** One engine's attempt at a scan, for comparing the engines. */
export interface OcrEngineRead {
  engine: OcrEngine;
  status: 'ok' | 'failed';
  errorCode: string | null;
  lines: number;
  /** Mean line confidence, 0 to 1; null when nothing was read. */
  meanConfidence: number | null;
  chosen: boolean;
  ms: number | null;
}

/** GET /scans/:id/reading: the text read from a scan, and how each engine did. */
export interface ScanReading {
  scanId: string;
  status: ReportStatus;
  errorCode: string | null;
  /** The engine whose lines are shown, picked by rule; null until read. */
  engine: OcrEngine | null;
  lines: OcrLine[];
  reads: OcrEngineRead[];
  /** DIG-64: filling the note from the lines (as VisitScan.structureStatus). */
  structureStatus: StructureStatus | null;
}

/** Messages for a scan that could not be read. The pages are always kept. */
export function scanErrorMessage(code: string | null): string {
  switch (code) {
    case 'not_configured':
      return 'Reading scanned pages is not available on this server. The pages are saved.';
    case 'file_missing':
      return 'The pages could not be found to read. Please scan them again.';
    case 'no_text':
      return 'No text was found on these pages. The pages are saved.';
    default:
      return 'The text could not be read. The pages are saved; type what you need.';
  }
}

/** What the phone's upload queue can send: a report, or a visit's scanned pages. */
export type UploadKind = ReportKind | 'scan' | 'photo';

// ---------------------------------------------------------------- visit photos (DIG-94)

/** What a photo on a visit shows. Eye photos first; a photo of a paper sketch replaces drawing. */
/** DIG-127 adds X-ray / film, wound, USG report and ECG photos. */
export const PHOTO_TYPES = [
  'fundus',
  'slit_lamp',
  'sketch',
  'other',
  'clinical',
  'xray',
  'wound',
  'usg_report',
  'ecg',
] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

export const PHOTO_TYPE_LABEL: Record<PhotoType, string> = {
  fundus: 'Fundus',
  slit_lamp: 'Slit-lamp',
  sketch: 'Sketch',
  other: 'Other',
  clinical: 'Clinical',
  xray: 'X-ray / film',
  wound: 'Wound',
  usg_report: 'USG report',
  ecg: 'ECG',
};

/** The eye a photo shows (eye consults; optional). */
export const PHOTO_EYES = ['OD', 'OS', 'OU'] as const;
export type PhotoEye = (typeof PHOTO_EYES)[number];

/**
 * DIG-132: where a clinical photo was taken. A list, not a body diagram. No genital or breast
 * sites: the prototype takes no intimate photos.
 */
export const BODY_SITES = [
  'scalp',
  'face',
  'neck',
  'chest',
  'back',
  'abdomen',
  'arm',
  'forearm',
  'hand',
  'thigh',
  'leg',
  'foot',
  'nail',
  'other',
] as const;
export type BodySite = (typeof BODY_SITES)[number];

export const BODY_SITE_LABEL: Record<BodySite, string> = {
  scalp: 'Scalp',
  face: 'Face',
  neck: 'Neck',
  chest: 'Chest',
  back: 'Back',
  abdomen: 'Abdomen',
  arm: 'Arm',
  forearm: 'Forearm',
  hand: 'Hand',
  thigh: 'Thigh',
  leg: 'Leg',
  foot: 'Foot',
  nail: 'Nail',
  other: 'Other site',
};

export const PHOTO_SIDES = ['left', 'right', 'both', 'midline'] as const;
export type PhotoSide = (typeof PHOTO_SIDES)[number];
export const PHOTO_SIDE_LABEL: Record<PhotoSide, string> = {
  left: 'Left',
  right: 'Right',
  both: 'Both',
  midline: 'Midline',
};

/** Shown on the photo controls for dermatology and urology (DIG-132). */
export const INTIMATE_PHOTO_REMINDER =
  'Do not photograph intimate areas (genitals, breasts). This prototype keeps no intimate photos.';

/** What the doctor picks before taking a photo. */
export interface PhotoDetails {
  photoType: PhotoType;
  eye: PhotoEye | null;
  /** Clinical photos only, and required for them. */
  bodySite?: BodySite | null;
  side?: PhotoSide | null;
}

/** One photo on a visit. View it with GET /reports/:id/file. */
export interface VisitPhoto {
  id: string;
  patientId: string;
  visitId: string;
  photoType: PhotoType;
  eye: PhotoEye | null;
  /** DIG-132: clinical photos only. */
  bodySite: BodySite | null;
  side: PhotoSide | null;
  mimeType: string;
  bytes: number;
  createdAt: string;
  createdByName: string;
  /** Added after the visit was signed (kept with the record, shown as added later). */
  addedAfterSigning: boolean;
  /** Only the visit's own doctor, and only while the visit is a draft. */
  canRemove: boolean;
}

/** DIG-132: a photo with its visit date, for comparing one body site across visits. */
export interface PatientPhoto extends VisitPhoto {
  visitDate: string;
}

/** "Right forearm", "Scalp", "Midline back". */
export function photoSiteLabel(p: { bodySite: BodySite | null; side: PhotoSide | null }): string | null {
  if (!p.bodySite) return null;
  const site = BODY_SITE_LABEL[p.bodySite];
  if (!p.side) return site;
  if (p.side === 'both') return `${site}, both sides`;
  return `${PHOTO_SIDE_LABEL[p.side]} ${site.toLowerCase()}`;
}

/** The body sites that have clinical photos, most photographed first, with how many visits. */
export function photoSites(photos: PatientPhoto[]): { site: BodySite; visits: number }[] {
  const by = new Map<BodySite, Set<string>>();
  for (const p of photos) {
    if (p.photoType !== 'clinical' || !p.bodySite) continue;
    by.set(p.bodySite, (by.get(p.bodySite) ?? new Set()).add(p.visitId));
  }
  return [...by]
    .map(([site, v]) => ({ site, visits: v.size }))
    .sort((a, b) => b.visits - a.visits || BODY_SITES.indexOf(a.site) - BODY_SITES.indexOf(b.site));
}

/** One site's photos, oldest visit first (then oldest photo), for side-by-side comparison. */
export function comparePhotos(photos: PatientPhoto[], site: BodySite): PatientPhoto[] {
  return photos
    .filter((p) => p.photoType === 'clinical' && p.bodySite === site)
    .sort((a, b) => a.visitDate.localeCompare(b.visitDate) || a.createdAt.localeCompare(b.createdAt));
}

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
