import type { SkinSeveritySummary } from './note/skin-severity';
import type { UrologySummary } from './note/urology-fields';
import type { PaedsDose } from './note/paeds-dose';
/**
 * Shared domain types for SwasthyaIQ (स्वास्थIQ) — Arihant prototype.
 * The API returns these shapes; the Android app and admin web consume them.
 * Keep this file free of runtime dependencies so it works in Node and React Native.
 */

import type { BodySide, EyeSide } from './note/body-side';
import type { RecoveryProgress } from './note/recovery';
import type { Pregnancy, PregnancyState } from './note/pregnancy';
import type { PregnancyRuleId } from './note/pregnancy-rx';
import type { GrowthVisit } from './growth/growth';
import type { ImmunisationRecord } from './immunisation/schedule';
import type { DevelopmentEntry } from './development/milestones';

export const PRODUCT_NAME = 'SwasthyaIQ';
export const PRODUCT_NAME_DEVANAGARI = 'स्वास्थIQ';
export const APP_DISPLAY_NAME = 'SwasthyaIQ · Arihant';
export const PROTOTYPE_BANNER = 'Prototype — not for clinical use';
export const RX_WATERMARK = 'SAMPLE — not a valid prescription';
export const SAMPLE_REG_NO_NOTE = 'sample — not a real registration number';

export const ROLES = ['doctor', 'admin'] as const;
export type Role = (typeof ROLES)[number];

/** DIG-115: five specialties added for Sprint 5; DIG-128: urology and dermatology. Details in specialty.ts. */
export const SPECIALTIES = [
  'gastro',
  'eye',
  'general_medicine',
  'paediatrics',
  'orthopaedics',
  'pain',
  'gynaecology',
  'urology',
  'dermatology',
] as const;
export type Specialty = (typeof SPECIALTIES)[number];

/** Where a consult-note field value came from (shown as a badge on every field). */
export const CAPTURE_SOURCES = ['dictated', 'scanned', 'typed'] as const;
export type CaptureSource = (typeof CAPTURE_SOURCES)[number];

/** not_arrived: appointment booked but not checked in. Doctors never see the token. */
export const QUEUE_STATUSES = ['not_arrived', 'waiting', 'in_consult', 'done'] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

export const VISIT_STATUSES = ['draft', 'signed'] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export const LANGUAGES = ['en', 'mr', 'hi', 'gu'] as const;
export type Language = (typeof LANGUAGES)[number];

export const EYES = ['RE', 'LE', 'BE'] as const;
export type Eye = (typeof EYES)[number];

/** O = other (DIG-106). */
export type Sex = 'M' | 'F' | 'O';

export interface UserSummary {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  specialty: Specialty | null;
  qualifications: string | null;
}

/** GET /admin/users: one row per login (wire format kept as the database names it). */
export interface AdminUserRow {
  username: string;
  display_name: string;
  role: Role;
  enabled: boolean;
  /** The Play review sample doctor (DIG-37); the clinic never sees its patients. */
  is_reviewer: boolean;
  /** Last remote sign-out, if any. */
  revoked_at: string | null;
}

/**
 * DIG-75: the dashboard views. Each one is a few headline numbers plus tables, for the date range
 * (IST days) and doctor chosen in the filters; every table can be downloaded as CSV.
 */
export const ADMIN_VIEWS = [
  'activity',
  'capture',
  'labs-rx',
  'engines',
  'cost',
  'feedback',
  'errors',
  'audit',
] as const;
export type AdminView = (typeof ADMIN_VIEWS)[number];

export type AdminCellKind =
  | 'text'
  | 'number'
  | 'percent'
  | 'minutes'
  | 'seconds'
  | 'datetime'
  | 'day'
  /** Rupees (DIG-77). */
  | 'inr';
export type AdminCell = string | number | null;

export interface AdminColumn {
  key: string;
  label: string;
  kind: AdminCellKind;
}

export interface AdminTable {
  id: string;
  title: string;
  /** What the numbers mean, or why the table is empty. */
  note?: string;
  columns: AdminColumn[];
  rows: Record<string, AdminCell>[];
}

export interface AdminTile {
  label: string;
  value: number | null;
  kind: AdminCellKind;
  hint?: string;
}

export interface AdminViewData {
  view: AdminView;
  from: string;
  to: string;
  /** Username, or null for all doctors (the Play review account left out). */
  doctor: string | null;
  /** Audit view only: the patient token filter (e.g. "G1"). */
  patient: string | null;
  tiles: AdminTile[];
  tables: AdminTable[];
  /** Plain notes, e.g. a part that arrives with a later story. */
  notes: string[];
}

/**
 * DIG-77: the rate table that turns recorded units (audio seconds, pages, tokens) into rupees, plus
 * the fixed AWS cost per month shared out by day. The admin edits the prices; the cost view always
 * prices with the rates as they are now.
 */
export const COST_RATE_IDS = [
  'usd_inr',
  'sarvam_stt',
  'textract_page',
  'opus5_input',
  'opus5_output',
  'aws_fixed_month',
] as const;
export type CostRateId = (typeof COST_RATE_IDS)[number];

/** Upper bound for any one price, to catch a typo (₹ or US$). */
export const COST_RATE_MAX = 1_000_000;

export interface CostRate {
  id: CostRateId;
  label: string;
  /** What one price buys, e.g. "audio minute", "page", "million tokens", "month". */
  per: string;
  currency: 'INR' | 'USD';
  price: number;
  updatedAt: string;
  /** Username of whoever changed it last; null for the starting value. */
  updatedBy: string | null;
}

/** PUT /admin/cost-rates: only the prices that change. */
export interface CostRatesUpdate {
  rates: { id: CostRateId; price: number }[];
}

/** GET /admin/stats: whole-database counts. */
export interface AdminStats {
  patients: number;
  visits: number;
  testVisits: number;
  auditEntries: number;
}

export interface Patient {
  id: string;
  token: string; // G1–G6, E1–E6; N1, N2… for patients added in the app (DIG-106)
  fullName: string;
  /** Whole years; worked out from dateOfBirth (today, India time) when there is one. */
  ageYears: number;
  /** DIG-116: YYYY-MM-DD, when known. Show the age with ageLabel() / ageSex(). */
  dateOfBirth: string | null;
  sex: Sex;
  guardianName: string | null;
  phone: string | null;
  primaryDoctorId: string;
  allergies: string[];
  /** Names of conditions that are not resolved (full detail is in PatientDetail.conditions). */
  conditions: string[];
}

export interface QueueEntry {
  patient: Patient;
  reason: string;
  status: QueueStatus;
  inConsultWithUserId: string | null;
  /** Display name of the doctor who has the patient open, e.g. "Dr. Saiyam Shah". */
  inConsultWithName: string | null;
  /** The patient's own doctor (whose queue they are booked in). */
  doctorName: string;
  /** Fictitious appointment time for today (ISO 8601), regenerated on every reset. */
  appointmentAt: string;
  /** Fictitious check-in time (ISO 8601); null while the patient has not arrived. */
  checkedInAt: string | null;
  /** Doctor-facing order: own patients first, then by appointment time. */
  isMine: boolean;
}

/** Response of "Reset queue" (doctor button, admin button, 2 am job). */
export interface QueueResetResult {
  reset: number;
}

export interface ConsultField {
  section: string; // e.g. "complaint", "vitals", "gastro", "eye"
  key: string; // e.g. "chief_complaint", "re_iop"
  value: string;
  source: CaptureSource;
  confirmed: boolean;
}

export interface RxLine {
  id: string;
  /** Seed data only; new lines are generic-only (decision 20 Nov). */
  medicineBrand: string | null;
  /** Catalogue item the line came from (DIG-69), or null when typed freely. */
  medicineId: string | null;
  /** "eye" lines need OD / OS / OU (RE / LE / BE on the wire) before signing (DIG-71). */
  route: MedicineRoute | null;
  /** Generic and strength, e.g. "pantoprazole 40 mg". */
  medicineGeneric: string;
  form: string;
  eye: Eye | null;
  /** DIG-124: the limb or joint a gel, patch or injection is for. Optional; never blocks signing. */
  side?: BodySide | null;
  /** DIG-129: where a topical medicine goes, e.g. "both elbows". Optional; free text, 80 characters. */
  applyTo?: string | null;
  dose: string;
  frequency: string;
  timing: string | null;
  duration: string;
  taper: string | null;
  instructionsEn: string | null;
  instructionsLocal: string | null;
  instructionsLanguage: Language | null;
}

export interface LabValue {
  testCode: string;
  testName: string;
  value: string;
  unit: string | null;
  refRange: string | null;
  flag: 'H' | 'L' | null;
}

export interface LabReport {
  id: string;
  reportDate: string; // ISO date
  labName: string | null;
  values: LabValue[];
  /** Tables kept as text, as printed, e.g. a culture's antibiotic sensitivity (2 Dec). */
  textBlocks: { title: string; text: string }[];
}

export interface VisitSummary {
  id: string;
  patientId: string;
  doctorId: string;
  doctorName: string;
  doctorSpecialty: Specialty | null;
  visitDate: string; // ISO date
  status: VisitStatus;
  version: number;
  diagnosis: string | null;
  /** ICD-10 code of the primary diagnosis, when coded (DIG-100). */
  diagnosisCode: string | null;
  /** When the latest version was saved, if the signed note was edited (DIG-97); else null. */
  editedAt: string | null;
  isSeed: boolean;
}

export interface VisitDetail extends VisitSummary {
  /**
   * DIG-49: the newest version. `version` is the one shown: equal to this unless an earlier
   * version was asked for (GET /visits/:id?version=n, read-only).
   */
  latestVersion: number;
  /** ISO 8601; null while the visit is a draft. */
  signedAt: string | null;
  /** ISO date of the planned follow-up, if set. */
  followUp: string | null;
  diagnoses: RecordedDiagnosis[];
  investigations: InvestigationOrder[];
  fields: ConsultField[];
  rxLines: RxLine[];
  labReports: LabReport[];
  /**
   * Edits made after signing, oldest first (DIG-97). The signed rows never change; the fields,
   * diagnoses, investigations and follow-up above are the latest version (amendments applied).
   */
  amendments: VisitAmendment[];
}

/** ICD-10 coded, or "Misc" free text (21 Nov: ICD-10 only, Misc allowed). */
export const DIAGNOSIS_KINDS = ['icd10', 'misc'] as const;
export type DiagnosisKind = (typeof DIAGNOSIS_KINDS)[number];

export const DIAGNOSIS_ROLES = ['primary', 'comorbidity'] as const;
export type DiagnosisRole = (typeof DIAGNOSIS_ROLES)[number];

export const DIAGNOSIS_CERTAINTIES = ['provisional', 'final'] as const;
export type DiagnosisCertainty = (typeof DIAGNOSIS_CERTAINTIES)[number];

// EYE_SIDES and BODY_SIDES live in note/body-side.ts (DIG-124) and are exported below.

/** A diagnosis as sent by the app. The tags are optional (DIG-53); see RecordedDiagnosis for defaults. */
export interface Diagnosis {
  kind: DiagnosisKind;
  /** e.g. "K21.9"; null for Misc. */
  icd10Code: string | null;
  label: string;
  /** Default: the first diagnosis is Primary, the rest Co-morbidity. */
  role?: DiagnosisRole;
  /** Default: Final. */
  certainty?: DiagnosisCertainty;
  /** Eye diagnoses only. */
  eye?: EyeSide | null;
  /** DIG-124: limb or joint diagnoses (specialties whose `sides` is 'body'). */
  side?: BodySide | null;
  /** ISO date; default: the visit date. */
  diagnosedOn?: string | null;
}

/** A diagnosis as stored and returned, with every tag filled in. */
export interface RecordedDiagnosis extends Diagnosis {
  role: DiagnosisRole;
  certainty: DiagnosisCertainty;
  eye: EyeSide | null;
  diagnosedOn: string;
}

/** A doctor's most-used diagnosis from their own visits (GET /diagnoses/favourites). */
export interface DiagnosisFavourite {
  icd10Code: string;
  label: string;
  uses: number;
}

/** ICD-10 code shape: letter, two digits, optional dot and 1–4 characters (e.g. K21.0, H40.1131). */
export const ICD10_CODE_RE = /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/;

export interface ConsultFieldInput {
  section: string;
  key: string;
  value: string;
  source: CaptureSource;
  confirmed: boolean;
  /** Device time of the edit (ISO 8601). An older edit never overwrites a newer one. */
  clientUpdatedAt: string;
}

/** An Rx line as sent by the app (DIG-70). `id` is picked by the app (a UUID). */
export type RxLineInput = Omit<RxLine, 'medicineBrand'>;

/**
 * Body of PUT /visits/:id (draft save). The app picks the visit id (a UUID) itself, so a save
 * queued offline and retried is idempotent: the first call creates the draft, later calls update it.
 * Fields are upserted by section + key; fields not sent are left as they are.
 */
export interface VisitDraftInput {
  patientId: string;
  fields?: ConsultFieldInput[];
  /** Replaces the whole list when sent, unless an edit with a newer clientUpdatedAt is already stored. */
  diagnoses?: Diagnosis[];
  diagnosesClientUpdatedAt?: string;
  /** Tests ordered at this visit (DIG-50). Replaces the whole list, same rule as diagnoses. */
  investigations?: InvestigationOrder[];
  investigationsClientUpdatedAt?: string;
  /** The prescription (DIG-70). Replaces the whole list, same rule as diagnoses. */
  rxLines?: RxLineInput[];
  rxClientUpdatedAt?: string;
  /** ISO date, or null to clear. */
  followUp?: string | null;
}

/**
 * Body of POST /visits/:id/amendments. `id` is picked by the app so a retried call is idempotent.
 * Only what changed is sent; lists (diagnoses, investigations) replace the whole list.
 */
export interface VisitAmendmentInput {
  id: string;
  /** Optional on the day the visit was signed (IST): recorded as "Same-day edit". Required after. */
  reason?: string;
  fields?: Omit<ConsultFieldInput, 'clientUpdatedAt'>[];
  diagnoses?: Diagnosis[];
  investigations?: InvestigationOrder[];
  /** The whole prescription after the edit (DIG-70). */
  rxLines?: RxLineInput[];
  /** Rx warnings the doctor saved past (DIG-71). */
  overrides?: RxOverride[];
  /** ISO date, or null to clear. */
  followUp?: string | null;
}

export interface VisitAmendment {
  id: string;
  /** The signed note is version 1; each amendment adds one. */
  version: number;
  amendedBy: string;
  amendedByName: string;
  reason: string;
  fields: Omit<ConsultFieldInput, 'clientUpdatedAt'>[];
  diagnoses: Diagnosis[] | null;
  investigations: InvestigationOrder[] | null;
  rxLines: RxLineInput[] | null;
  /** Absent when the follow-up was not changed. */
  followUp?: string | null;
  createdAt: string;
}

/** Why a sign was refused (422 `sign_blocked`). */
export interface SignProblem {
  code: 'no_diagnosis' | 'unconfirmed_fields' | 'rx_eye_missing' | 'proposals_pending';
  /** For unconfirmed_fields: "section.key" of each field still waiting for the doctor. */
  fields?: string[];
  /** For rx_eye_missing (DIG-71): ids of eye-medicine lines with no OD / OS / OU. */
  rxLines?: string[];
  /** For proposals_pending (DIG-55): how many dictated or scanned values still wait for a decision. */
  count?: number;
}

/** Advisory Rx warnings (DIG-71). They never block; signing past one is logged as an override. */
/** DIG-126 adds 'pregnancy' (pregnancy and breastfeeding; the rule id says which). */
/** DIG-122 adds 'dose' (a child's dose against the weight; the rule id says which limit). */
export const RX_WARNING_KINDS = ['allergy', 'duplicate', 'pregnancy', 'dose'] as const;
export type RxWarningKind = (typeof RX_WARNING_KINDS)[number];

/**
 * A warning the doctor signed past. `rule` names the rule, never clinical text, e.g.
 * "allergy:penicillin", "duplicate:class:ppi", "duplicate:other-doctor".
 */
export interface RxOverride {
  rxLineId: string;
  kind: RxWarningKind;
  rule: string;
}

/** Body of POST /visits/:id/sign (optional). */
export interface SignInput {
  overrides?: RxOverride[];
}

export const CONDITION_STATUSES = ['active', 'controlled', 'resolved'] as const;
export type ConditionStatus = (typeof CONDITION_STATUSES)[number];

export interface ConditionStatusChange {
  status: ConditionStatus;
  /** null for conditions loaded with the seed or migrated from the old list. */
  changedByName: string | null;
  changedAt: string;
}

export interface PatientCondition {
  id: string;
  name: string;
  icd10Code: string | null;
  status: ConditionStatus;
  /** ISO date the condition started, if known. */
  since: string | null;
  updatedAt: string;
  /** Every status the condition has had, oldest first. */
  history: ConditionStatusChange[];
}

/** Body of POST /patients/:id/conditions. */
export interface PatientConditionInput {
  name: string;
  icd10Code?: string | null;
  status: ConditionStatus;
  since?: string | null;
}

/** Body of POST /patients/:id/allergies (DIG-99): adds one allergy to the patient's list. */
export interface AllergyInput {
  name: string;
}

/** The patient's allergy list after the change. */
export interface AllergyList {
  allergies: string[];
}

/** Body of PATCH /patients/:id/conditions/:conditionId. */
export interface PatientConditionUpdate {
  status: ConditionStatus;
}

/** A test ordered at a visit. `testCode` matches LabValue.testCode when the test has a lab result. */
export interface InvestigationOrder {
  testName: string;
  testCode: string | null;
}

/**
 * Ordered on a signed visit and still waiting: a lab test with no result on or after the visit
 * date, or a test without a lab code (imaging, OCT…) until the ordering doctor's next visit.
 */
export interface PendingTest extends InvestigationOrder {
  visitId: string;
  visitDate: string;
  doctorId: string;
  doctorName: string;
}

/** The prescription from one signed visit, with who wrote it. */
export interface PrescriptionSummary {
  visitId: string;
  visitDate: string;
  doctorId: string;
  doctorName: string;
  doctorSpecialty: Specialty | null;
  advice: string | null;
  lines: RxLine[];
}

/** The most recent confirmed result of one test. */
export interface LatestLab extends LabValue {
  reportDate: string;
}

/** DIG-49: one value over time. `series` is "OD" / "OS" for IOP, else the test code. */
export interface TrendPoint {
  date: string;
  /** The number, when the value is numeric. */
  value: number | null;
  /** As written, e.g. "8.1" or "<5". */
  text: string;
  flag: 'H' | 'L' | null;
  series: string;
  /** The visit it came from (IOP), or null for a lab report. */
  visitId: string | null;
}

/** GET /patients/:id/trends/:code: a lab test (e.g. ALT, HBA1C) or "IOP" from the eye exam. */
export interface Trend {
  code: string;
  name: string;
  unit: string | null;
  refRange: string | null;
  /** Oldest first. */
  points: TrendPoint[];
}

/** GET /patients/:id/trends: what can be shown as a trend for this patient. */
export interface TrendOption {
  code: string;
  name: string;
  count: number;
}

export interface PatientDetail {
  patient: Patient;
  conditions: PatientCondition[];
  /** Newest first. Filtered when GET /patients/:id is called with ?doctorId=. */
  visits: VisitSummary[];
  /** Most recent signed visit by either doctor (never filtered). */
  lastVisit: VisitSummary | null;
  /** Most recent signed prescription by either doctor. */
  lastRx: PrescriptionSummary | null;
  /** Each doctor's latest signed prescription: what the patient should be taking now. */
  currentMedicines: PrescriptionSummary[];
  /**
   * DIG-125: pregnant or breastfeeding today, for every doctor's banner; the gynaecology card
   * uses the same record. Null when neither.
   */
  pregnancy: { state: PregnancyState; pregnancy: Pregnancy } | null;
  /** DIG-124: the open recovery plan (orthopaedics), with progress from signed visits. */
  recovery: RecoveryProgress | null;
  /** Latest confirmed value of each lab test, by test code. */
  latestLabs: LatestLab[];
  pendingTests: PendingTest[];
  /** DIG-123: the newest pain score from a signed visit (any doctor), and the one before it. */
  pain: PainSummary | null;
  /**
   * DIG-119: weight, length / height and head circumference from signed visits (any doctor), oldest
   * first; empty for patients over 18. Centiles are worked out in shared/src/growth.
   */
  growth: GrowthVisit[];
  /** DIG-120: vaccine records (corrections included) for patients 18 and under; empty otherwise. */
  immunisations: ImmunisationRecord[];
  /** DIG-121: milestone marks from signed visits, oldest first; empty over 18. */
  development: DevelopmentEntry[];
  /** DIG-130: the newest IPSS total from a signed visit (any doctor), and the one before it. */
  ipss: IpssSummary | null;
  /** DIG-134: the newest complete PASI and DLQI from signed visits (any doctor), each with the one before. */
  skinSeverity: SkinSeveritySummary | null;
  /** DIG-131: latest PSA (labs), Qmax, PVR and stones (signed visits, any doctor). */
  urology: UrologySummary | null;
}

export interface IpssSummary {
  total: number;
  qol: number | null;
  visitDate: string;
  previous: number | null;
}

export interface PainSummary {
  score: number;
  visitDate: string;
  previous: number | null;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  db: 'up' | 'down';
  time: string;
}

/** Case-insensitive user-ID normalisation (Cognito usernames are stored lower-case). */
export function normaliseUsername(input: string): string {
  return input.trim().toLowerCase();
}

/**
 * Sort a queue so the signed-in doctor's own patients come first, then by appointment time
 * (ISO strings in the same time zone sort correctly as text), then by token as a tie-break.
 */
export function sortQueue<T extends { isMine: boolean; appointmentAt: string; patient: { token: string } }>(
  entries: T[],
): T[] {
  return [...entries].sort((a, b) => {
    if (a.isMine !== b.isMine) return a.isMine ? -1 : 1;
    if (a.appointmentAt !== b.appointmentAt) return a.appointmentAt < b.appointmentAt ? -1 : 1;
    return a.patient.token.localeCompare(b.patient.token, 'en', { numeric: true });
  });
}

// ---------------------------------------------------------------- medicines (DIG-69)

/** Where a medicine goes. Eye routes need OD / OS / OU on every Rx line (DIG-70/71). */
/** DIG-129: topical is for skin creams, ointments, gels, lotions and shampoos. */
/** DIG-127 adds injections (IM / IV / local, said in the form), vaginal pessaries and gels, skin patches and inhalers. */
export const MEDICINE_ROUTES = [
  'oral',
  'eye',
  'topical',
  'injection',
  'vaginal',
  'transdermal',
  'inhaled',
] as const;
export type MedicineRoute = (typeof MEDICINE_ROUTES)[number];

/**
 * Drug classes the allergy check matches against the patient's allergies (DIG-71). A patient
 * allergic to a class is warned about every medicine in it.
 */
export const ALLERGY_CLASSES = [
  'penicillin',
  'cephalosporin',
  'sulfonamide',
  'nsaid',
  'fluoroquinolone',
  'aminoglycoside',
  'nitroimidazole',
  'tetracycline',
  'opioid',
] as const;
export type AllergyClass = (typeof ALLERGY_CLASSES)[number];

/** Usual sig for a medicine, used to pre-fill a new Rx line. Frequency is 4-slot (1-0-0-1). */
export interface MedicineDefaults {
  dose: string;
  frequency: string;
  timing: string | null;
  duration: string;
  /** e.g. "6× a day for 1 week, then 4×, 3×, 2×, 1× a day, one week each". */
  taper?: string | null;
}

/**
 * One catalogue item. Generic names only (decision 20 Nov): no brands. Indicative, not a
 * validated formulary.
 */
export interface Medicine {
  /** Stable slug, e.g. "pantoprazole-40-tab". */
  id: string;
  specialty: Specialty;
  /** Lower-case generic, e.g. "pantoprazole". */
  generic: string;
  /** e.g. "40 mg", "0.5%". */
  strength: string;
  /** e.g. "Tablet", "Eye drops". */
  form: string;
  route: MedicineRoute;
  /** Therapeutic class, used by the duplicate check, e.g. "ppi", "prostaglandin". */
  therapeuticClass: string;
  allergyClasses: AllergyClass[];
  /** DIG-126: the pregnancy and breastfeeding rule (shared/src/note/pregnancy-rx.ts). */
  pregnancyRule: PregnancyRuleId;
  /** DIG-122: children's dose range and maximums (paediatric medicines only). */
  paedsDose?: PaedsDose;
  defaults: MedicineDefaults;
}

/** A line of an order set: a catalogue medicine with the set's own sig where it differs. */
export interface OrderSetLine extends Partial<MedicineDefaults> {
  medicineId: string;
}

export interface OrderSet {
  id: string;
  specialty: Specialty;
  name: string;
  lines: OrderSetLine[];
}

/** GET /medicines: the catalogue and order sets for the doctor's specialty. */
export interface MedicineCatalogue {
  /** Shown in the picker: the list is indicative, not a validated formulary. */
  note: string;
  medicines: Medicine[];
  orderSets: OrderSet[];
}

/** GET /medicines/favourites: the doctor's most-prescribed catalogue items. */
export interface MedicineFavourite {
  medicineId: string;
  uses: number;
}

// DIG-136: logo and taglines.
export * from './brand';

// ---------------------------------------------------------------- consult note helpers
// Field definitions and the summary builder, shared by the app (review, print-copy editor) and
// the API (A4 PDF, DIG-72), so both lay out the same DIG-29 sections from the same note.
export * from './note/time';
export * from './note/fields';
export * from './note/consult-fields';
export * from './note/eye-fields';
export * from './note/gastro-fields';
export * from './note/pain-fields';
export * from './note/ipss';
export * from './note/skin-severity';
export * from './note/urology-fields';
export * from './note/lesions';
export * from './note/paeds-dose';
export * from './note/body-side';
export * from './note/recovery';
export * from './note/pregnancy';
export * from './note/pregnancy-rx';
export * from './note/glasses';
export * from './note/rx-lines';
export * from './note/rx-checks';
export * from './note/summary';
export * from './note/proposals';
export * from './note/pick-lists';

// ---------------------------------------------------------------- A4 summary (DIG-72/73)

/** One Rx line on the A4: drug column and patient-instruction column (DIG-29 page 2). */
export interface SummaryMedicine {
  /** The Rx line id. */
  id: string;
  /** "Pantoprazole 40 mg · Tablet · OU". */
  drug: string;
  /** "1 · 1-0-0-0 · oral · before food · 14 days · Qty 14 · 28 Nov → 11 Dec 2026". */
  instruction: string;
  taper: string | null;
  /** The Gujarati / Hindi / Marathi line, if any. */
  local: string | null;
  localLanguage: 'mr' | 'hi' | 'gu' | null;
}

export interface SummarySection {
  /** Stable id from the title, e.g. "advice". The print-copy editor replaces lines by id. */
  id: string;
  title: string;
  lines: string[];
  /** Only on the "medication-order" section. */
  medicines?: SummaryMedicine[];
  /** DIG-105: the glasses prescription as a table (OD / OS rows); `lines` then holds the details. */
  table?: { head: string[]; rows: string[][] };
  /** DIG-104: always printed (vitals when recorded, medication order, plan). */
  required?: boolean;
}

/** DIG-104: a doctor's default sections left off the printed A4 (GET / PUT /me/print-sections). */
export interface PrintSections {
  /** Section ids, e.g. "family-and-social-history". Required sections are never hidden. */
  hidden: string[];
}

/**
 * The consultation summary with the prescription, as laid out on the A4 (DIG-29). Built by the
 * API from the latest version of the visit; GET /visits/:id/summary.
 */
export interface SummaryDocument {
  visitId: string;
  version: number;
  status: VisitStatus;
  clinic: string;
  doctor: {
    name: string;
    qualifications: string | null;
    specialty: Specialty | null;
    /** "Reg. No. 00000 (sample — not a real registration number)". */
    registration: string;
  };
  patient: { name: string; ageSex: string; date: string };
  sections: SummarySection[];
  /** ISO time of signing (or of the latest edit); null for a draft. */
  signedAt: string | null;
}

/**
 * Body of POST /visits/:id/print-copy (DIG-73): reworded text for this printout only. Never
 * written back to the visit; the PDF footer says "print copy edited".
 */
export interface PrintCopyInput {
  version: number;
  /** DIG-104: sections left off this printout; omitted = the doctor's default. */
  hidden?: string[];
  /** True when the doctor chose sections for this print only (footer note, audited). */
  customSections?: boolean;
  sections: { id: string; lines: string[] }[];
  medicines?: { id: string; instruction: string; local: string | null }[];
}

// ---------------------------------------------------------------- usage events (DIG-42)

/**
 * Events the app sends (POST /usage-events) for the validation metrics. IDs, numbers and fixed
 * labels only: never patient names or clinical text. The server records its own events too
 * (consult.opened, visit.signed, visit.amended) and every AI call (Sprint 4).
 */
export const APP_EVENT_TYPES = [
  'review.opened',
  'rx.completed',
  'pdf.viewed',
  'pdf.shared',
  'field.accepted',
  'field.edited',
  'field.rejected',
  'language.detected',
  'lab.corrected',
  'app.error',
  /** DIG-45: one per app session (opened, or back after 30 minutes away), for the crash-free rate. */
  'app.session',
] as const;
export type AppEventType = (typeof APP_EVENT_TYPES)[number];

export interface AppEvent {
  type: AppEventType;
  /** Device time (ISO 8601). */
  at: string;
  visitId?: string | null;
  /** Durations, e.g. consult to review, first Rx line to sign. */
  seconds?: number;
  count?: number;
  /** Capture mode of the field (field.* events). */
  source?: CaptureSource;
  /** Field key or section, e.g. "vitals.bp" — a key, never its value. */
  field?: string;
  language?: Language;
  /** app.error: a short code such as "SIGN-NET"; never a message. */
  code?: string;
  /** Where it happened, e.g. "consult", "summary". */
  screen?: string;
}

export interface AppEventBatch {
  events: AppEvent[];
}

/** GET /admin/usage: counts and averages per IST day, doctor and event type. */
export interface UsageRow {
  day: string;
  userId: string | null;
  username: string | null;
  eventType: string;
  count: number;
  /** Average seconds, where the event carries a duration. */
  avgSeconds: number | null;
  units: number;
  unitType: string | null;
  costInr: number | null;
}
export * from './labs/lab-tests';
export * from './labs/extraction';
export * from './labs/reports';
export * from './labs/lab-parse';
export * from './dictation';
export * from './added-patients';
export * from './specialty';
export * from './age';
export * from './growth/growth';
export * from './immunisation/iap-schedule';
export * from './immunisation/schedule';
export * from './development/milestones';
export { lmsZ, normalCdf, type LmsRow } from './growth/lms';
export { WHO_SOURCE } from './growth/who-lms';
export { IAP_SOURCE } from './growth/iap';
export * from './feedback';
export * from './crash';
