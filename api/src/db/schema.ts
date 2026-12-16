/** Kysely table types. Keep in step with migrations/*.sql. */
import type { ColumnType, Generated } from 'kysely';
import type {
  BodySite,
  PhotoSide,
  BodySide,
  PregnancyOutcome,
  RecoveryMilestone,
  RecoveryTemplateId,
  Specialty,
} from '@swasthyaiq/shared';

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type DateCol = ColumnType<string, string, string>;
type Numeric = ColumnType<string | null, number | string | null | undefined, number | string | null>;

export interface UsersTable {
  id: Generated<string>;
  username: string;
  cognito_sub: string | null;
  display_name: string;
  role: 'doctor' | 'admin';
  specialty: Specialty | null;
  qualifications: string | null;
  registration_no: string | null;
  is_reviewer: Generated<boolean>;
  enabled: Generated<boolean>;
  created_at: Timestamp;
}

/** DIG-75 (migration 024): one row per sign-in (Cognito auth_time) per user. */
export interface UserSignInsTable {
  user_id: string;
  auth_time: ColumnType<Date, Date | string, Date | string>;
  client: 'android' | 'admin-web' | 'other';
  first_seen_at: Generated<Date>;
}

export interface SessionRevocationsTable {
  user_id: string;
  revoked_at: Timestamp;
  revoked_by: string | null;
}

export interface PatientsTable {
  id: Generated<string>;
  token: string;
  full_name: string;
  age_years: number;
  /** DIG-116 (migration 032): YYYY-MM-DD, when known. */
  date_of_birth: ColumnType<string | null, string | null | undefined, string | null>;
  sex: 'M' | 'F' | 'O';
  guardian_name: string | null;
  phone: string | null;
  primary_doctor_id: string;
  allergies: Generated<string[]>;
  is_seed: Generated<boolean>;
  /** DIG-106 (migration 023): the doctor who added this sample patient in the app; null = built-in seed. */
  added_by: ColumnType<string | null, string | null | undefined, string | null>;
  created_at: Timestamp;
}

export type ConditionStatusCol = 'active' | 'controlled' | 'resolved';

export interface PatientConditionsTable {
  id: Generated<string>;
  patient_id: string;
  name: string;
  icd10_code: string | null;
  status: ConditionStatusCol;
  since: DateCol | null;
  is_seed: Generated<boolean>;
  updated_by: string | null;
  updated_at: Timestamp;
  created_at: Timestamp;
}

export interface PatientConditionHistoryTable {
  id: Generated<string>;
  condition_id: string;
  status: ConditionStatusCol;
  changed_by: string | null;
  changed_at: Timestamp;
}

export interface InvestigationOrdersTable {
  id: Generated<string>;
  visit_id: string;
  position: number;
  test_name: string;
  test_code: string | null;
}

export interface QueueEntriesTable {
  patient_id: string;
  reason: string;
  status: Generated<'not_arrived' | 'waiting' | 'in_consult' | 'done'>;
  in_consult_with: string | null;
  status_changed_at: Timestamp;
  appointment_at: ColumnType<Date, Date | string, Date | string>;
  checked_in_at: Timestamp | null;
}

export interface VisitsTable {
  id: Generated<string>;
  patient_id: string;
  doctor_id: string;
  visit_date: DateCol;
  status: Generated<'draft' | 'signed'>;
  version: Generated<number>;
  diagnosis: string | null;
  icd10_code: string | null;
  follow_up: DateCol | null;
  is_seed: Generated<boolean>;
  signed_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  diagnoses_client_updated_at: ColumnType<
    Date | null,
    Date | string | null | undefined,
    Date | string | null
  >;
  rx_client_updated_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  investigations_client_updated_at: ColumnType<
    Date | null,
    Date | string | null | undefined,
    Date | string | null
  >;
}

export interface VisitDiagnosesTable {
  id: Generated<string>;
  visit_id: string;
  position: number;
  kind: 'icd10' | 'misc';
  icd10_code: string | null;
  label: string;
  role: Generated<'primary' | 'comorbidity'>;
  certainty: Generated<'provisional' | 'final'>;
  eye: 'OD' | 'OS' | 'OU' | null;
  diagnosed_on: DateCol | null;
  /** DIG-124 (migration 033). */
  side: ColumnType<BodySide | null, BodySide | null | undefined, BodySide | null>;
}

export interface VisitAmendmentsTable {
  id: Generated<string>;
  visit_id: string;
  version: number;
  amended_by: string;
  reason: string;
  changes: unknown;
  created_at: Timestamp;
}

export interface ConsultFieldsTable {
  id: Generated<string>;
  visit_id: string;
  section: string;
  key: string;
  value: string;
  source: 'dictated' | 'scanned' | 'typed';
  confirmed: Generated<boolean>;
  confidence: Numeric;
  original_language: 'en' | 'mr' | 'hi' | 'gu' | null;
  original_transcript: string | null;
  updated_at: Timestamp;
  client_updated_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
}

export interface PrescriptionsTable {
  id: Generated<string>;
  visit_id: string;
  advice: string | null;
  pdf_s3_key: string | null;
  created_at: Timestamp;
}

export interface RxLinesTable {
  id: Generated<string>;
  prescription_id: string;
  position: number;
  medicine_brand: string | null;
  medicine_id: string | null;
  route: 'oral' | 'eye' | 'topical' | 'injection' | 'vaginal' | 'transdermal' | 'inhaled' | null;
  medicine_generic: string;
  form: string;
  eye: 'RE' | 'LE' | 'BE' | null;
  /** DIG-124 (migration 033). */
  side: ColumnType<BodySide | null, BodySide | null | undefined, BodySide | null>;
  /** DIG-129 (migration 038). */
  apply_to: ColumnType<string | null, string | null | undefined, string | null>;
  dose: string;
  frequency: string;
  timing: string | null;
  duration: string;
  taper: string | null;
  instructions_en: string | null;
  instructions_local: string | null;
  instructions_language: 'mr' | 'hi' | 'gu' | null;
  source: Generated<'dictated' | 'scanned' | 'typed'>;
}

export interface PrintPreferencesTable {
  user_id: string;
  hidden_sections: string[];
  updated_at: Generated<Date>;
}

export interface VisitDocumentsTable {
  visit_id: string;
  version: number;
  s3_key: string;
  bytes: number;
  created_at: Generated<Date>;
}

export interface RxOverridesTable {
  id: Generated<string>;
  visit_id: string;
  rx_line_id: string;
  /** DIG-126 (migration 035) adds 'pregnancy'. */
  kind: 'allergy' | 'duplicate' | 'pregnancy' | 'dose';
  rule: string;
  overridden_by: string;
  created_at: Generated<Date>;
}

export interface AttachmentsTable {
  id: Generated<string>;
  patient_id: string;
  visit_id: string | null;
  kind: 'photo' | 'scan' | 'lab_report' | 'narrative_report' | 'rx_pdf' | 'audio';
  s3_key: string;
  mime_type: string;
  bytes: number;
  summary: string | null;
  created_by: string;
  created_at: Timestamp;
  /** DIG-65 (migration 013): reading in the background. */
  status: ColumnType<
    'processing' | 'ready' | 'failed',
    'processing' | 'ready' | 'failed' | undefined,
    'processing' | 'ready' | 'failed'
  >;
  error_code: string | null;
  pages: number | null;
  report_type: string | null;
  report_date: ColumnType<string | null, string | null | undefined, string | null>;
  client_upload_id: string | null;
  read_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  /** DIG-63 (migration 019): reading attempts for a scan (3 at most). */
  ocr_attempts: Generated<number>;
  /** DIG-94 (migration 021): kind = 'photo' only. */
  photo_type: ColumnType<PhotoType | null, PhotoType | null | undefined, PhotoType | null>;
  eye: ColumnType<
    'OD' | 'OS' | 'OU' | null,
    'OD' | 'OS' | 'OU' | null | undefined,
    'OD' | 'OS' | 'OU' | null
  >;
  /** DIG-132 (migration 039): clinical photos only. */
  body_site: ColumnType<BodySite | null, BodySite | null | undefined, BodySite | null>;
  photo_side: ColumnType<PhotoSide | null, PhotoSide | null | undefined, PhotoSide | null>;
  /** DIG-64 (migration 020): a read scan structured into proposals. */
  structure_status: ColumnType<
    StructureStatusColumn | null,
    StructureStatusColumn | null | undefined,
    StructureStatusColumn | null
  >;
}

/** DIG-63: one engine's reading of a scan. */
export interface ScanReadsTable {
  id: Generated<string>;
  attachment_id: string;
  engine: 'textract' | 'vision';
  status: 'ok' | 'failed';
  error_code: string | null;
  lines: ColumnType<{ page: number; text: string; confidence: number }[], string | undefined, string>;
  mean_confidence: Numeric;
  chosen: Generated<boolean>;
  ms: number | null;
  created_at: Timestamp;
}

/** DIG-63: settings the admin changes at run time (e.g. ocr_engine). */
export interface AppSettingsTable {
  key: string;
  value: string;
  updated_by: string | null;
  updated_at: Timestamp;
}

export interface AppFeedbackTable {
  id: Generated<string>;
  user_id: string;
  screen: string;
  app_version: string;
  note: string | null;
  voice_status: 'none' | 'done' | 'empty' | 'failed';
  voice_seconds: ColumnType<string | null, string | number | null, string | number | null>;
  transcript: string | null;
  created_at: Timestamp;
}

export interface ConsultFeedbackTable {
  visit_id: string;
  doctor_id: string;
  outcome: 'worked' | 'not_worked';
  areas: string[];
  note: string | null;
  voice_status: 'none' | 'done' | 'empty' | 'failed';
  voice_seconds: ColumnType<string | null, string | number | null, string | number | null>;
  transcript: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DoctorPickListsTable {
  user_id: string;
  list_id: string;
  hidden: string[];
  added: string[];
  order_labels: string[];
  client_updated_at: ColumnType<Date, Date | string, Date | string>;
  updated_at: Timestamp;
}

export interface CrashReportsTable {
  id: string;
  source: 'app' | 'api';
  kind: 'crash' | 'error' | 'freeze';
  user_id: string | null;
  session_id: string | null;
  at: ColumnType<Date, Date | string, Date | string>;
  screen: string;
  app_version: string | null;
  name: string;
  message: string;
  frames: string[];
  freeze_ms: number | null;
  status_code: number | null;
  received_at: Generated<Date>;
}

export interface CostRatesTable {
  id: string;
  label: string;
  per: string;
  currency: 'INR' | 'USD';
  price: ColumnType<string, string | number, string | number>;
  sort: number;
  updated_by: string | null;
  updated_at: Timestamp;
}

export interface LabReportsTable {
  id: Generated<string>;
  patient_id: string;
  visit_id: string | null;
  attachment_id: string | null;
  report_date: DateCol;
  lab_name: string | null;
  confirmed: Generated<boolean>;
  is_seed: Generated<boolean>;
  created_at: Timestamp;
  /** DIG-67 (migration 014). */
  confirmed_by: string | null;
  confirmed_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  /** Migration 016: [{ title, text }], e.g. an antibiotic sensitivity table as printed. */
  text_blocks: ColumnType<{ title: string; text: string }[], string | undefined, string>;
}

export interface LabValuesTable {
  id: Generated<string>;
  lab_report_id: string;
  test_code: string;
  test_name: string;
  value_text: string;
  value_num: Numeric;
  unit: string | null;
  ref_range: string | null;
  flag: 'H' | 'L' | null;
  confidence: Numeric;
  /** DIG-65 (migration 013). */
  abnormal: Generated<boolean>;
  section: string | null;
  page: number | null;
  checks: ColumnType<string[], string[] | undefined, string[]>;
  position: number | null;
  /** DIG-67 (migration 014): changed or typed by the doctor. */
  edited: Generated<boolean>;
}

export interface FieldProposalsTable {
  id: Generated<string>;
  visit_id: string;
  batch_id: string;
  position: number;
  source: 'dictated' | 'scanned';
  attachment_id: string | null;
  section: string;
  key: string;
  value: string;
  confidence: ColumnType<string, number | string, number | string>;
  alternatives: ColumnType<string[], string[] | undefined, string[]>;
  status: ColumnType<
    'pending' | 'accepted' | 'edited' | 'rejected',
    'pending' | undefined,
    'pending' | 'accepted' | 'edited' | 'rejected'
  >;
  decided_by: string | null;
  decided_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  created_at: Timestamp;
  /** DIG-59: 'field' fills a consult field; the others add to a list on the visit. */
  kind: ColumnType<ProposalKindColumn, ProposalKindColumn | undefined, ProposalKindColumn>;
  /** Structured value for list kinds (JSON); null for fields. */
  payload: ColumnType<unknown, string | null | undefined, string | null>;
}

type ProposalKindColumn = 'field' | 'rx_line' | 'investigation' | 'diagnosis' | 'follow_up';
type DictationSection = 'history' | 'orders';
type PhotoType =
  'fundus' | 'slit_lamp' | 'sketch' | 'other' | 'clinical' | 'xray' | 'wound' | 'usg_report' | 'ecg';
type StructureStatusColumn = 'pending' | 'done' | 'empty' | 'failed';

export interface DictationsTable {
  id: Generated<string>;
  visit_id: string;
  doctor_id: string;
  engine: string;
  status: ColumnType<'open' | 'stopped', 'open' | 'stopped' | undefined, 'open' | 'stopped'>;
  audio_seconds: ColumnType<string, number | string | undefined, number | string>;
  created_at: Timestamp;
  stopped_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  /** DIG-60 (migration 022): the consult page it was made on. */
  section: ColumnType<DictationSection, DictationSection | undefined, DictationSection>;
  /** DIG-59: structuring into proposals after Stop. */
  structure_status: ColumnType<
    StructureStatusColumn | null,
    StructureStatusColumn | null | undefined,
    StructureStatusColumn | null
  >;
}

export interface DictationSegmentsTable {
  dictation_id: string;
  seq: number;
  text: string;
  language: string | null;
  created_at: Timestamp;
}

export interface AuditLogTable {
  id: Generated<string>;
  user_id: string | null;
  username: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  http_method: string | null;
  path: string | null;
  status_code: number | null;
  at: Timestamp;
}

export interface UsageEventsTable {
  id: Generated<string>;
  user_id: string | null;
  event_type: string;
  units: Generated<string>;
  unit_type: string | null;
  cost_inr: Numeric;
  meta: Generated<unknown>;
  at: Timestamp;
}

/** DIG-124 (migration 033): one open plan per patient. */
export interface RecoveryPlansTable {
  id: Generated<string>;
  patient_id: string;
  doctor_id: string;
  template: RecoveryTemplateId;
  title: string;
  side: BodySide | null;
  start_date: DateCol;
  milestones: ColumnType<RecoveryMilestone[], string, string>;
  closed_on: ColumnType<string | null, string | null | undefined, string | null>;
  created_at: Generated<Date>;
}

/** DIG-125 (migration 034): one ongoing pregnancy per patient. */
/** DIG-120 (migration 036): vaccine doses; read-only once their visit is signed. */
export interface ImmunisationsTable {
  id: Generated<string>;
  patient_id: string;
  dose_id: string;
  given_on: DateCol;
  elsewhere: Generated<boolean>;
  brand: string | null;
  batch: string | null;
  source: Generated<'typed' | 'scanned'>;
  visit_id: string | null;
  replaces: string | null;
  reason: string | null;
  removed: Generated<boolean>;
  recorded_by: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PregnanciesTable {
  id: Generated<string>;
  patient_id: string;
  recorded_by: string;
  lmp: ColumnType<string | null, string | null, string | null>;
  scan_edd: ColumnType<string | null, string | null, string | null>;
  gravida: number;
  para: number;
  living: number;
  abortions: number;
  normal_deliveries: number;
  caesarean_deliveries: number;
  risk_flags: string[];
  risk_other: string | null;
  outcome: ColumnType<PregnancyOutcome | null, PregnancyOutcome | null | undefined, PregnancyOutcome | null>;
  ended_on: ColumnType<string | null, string | null | undefined, string | null>;
  breastfeeding_until: ColumnType<string | null, string | null | undefined, string | null>;
  created_at: Generated<Date>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface Database {
  users: UsersTable;
  session_revocations: SessionRevocationsTable;
  user_sign_ins: UserSignInsTable;
  patients: PatientsTable;
  patient_conditions: PatientConditionsTable;
  patient_condition_history: PatientConditionHistoryTable;
  queue_entries: QueueEntriesTable;
  visits: VisitsTable;
  visit_diagnoses: VisitDiagnosesTable;
  investigation_orders: InvestigationOrdersTable;
  visit_amendments: VisitAmendmentsTable;
  consult_fields: ConsultFieldsTable;
  prescriptions: PrescriptionsTable;
  rx_lines: RxLinesTable;
  recovery_plans: RecoveryPlansTable;
  pregnancies: PregnanciesTable;
  immunisations: ImmunisationsTable;
  rx_overrides: RxOverridesTable;
  visit_documents: VisitDocumentsTable;
  print_preferences: PrintPreferencesTable;
  attachments: AttachmentsTable;
  scan_reads: ScanReadsTable;
  app_settings: AppSettingsTable;
  cost_rates: CostRatesTable;
  app_feedback: AppFeedbackTable;
  consult_feedback: ConsultFeedbackTable;
  doctor_pick_lists: DoctorPickListsTable;
  crash_reports: CrashReportsTable;
  lab_reports: LabReportsTable;
  field_proposals: FieldProposalsTable;
  dictations: DictationsTable;
  dictation_segments: DictationSegmentsTable;
  lab_values: LabValuesTable;
  audit_log: AuditLogTable;
  usage_events: UsageEventsTable;
}
