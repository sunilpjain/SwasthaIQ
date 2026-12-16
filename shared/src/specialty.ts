import type { Specialty } from './index';
import type { SideStyle } from './note/body-side';
import type { PhotoType } from './labs/reports';

/**
 * DIG-115: everything that differs by specialty, in one place, so a new specialty never falls back
 * to gastro or eye screens. Lists that are long (complaint, procedure and investigation chips) stay
 * in their own files as `Record<Specialty, …>`, so the compiler makes every specialty fill them.
 *
 * The content for the specialties added in Sprint 5 (DIG-127, DIG-129) is a DRAFT for each doctor
 * to confirm.
 */

/**
 * Which examination and plan sections the consult shows:
 * - gastro: general exam, P/A card with alarm features, gastro plan-type chips;
 * - eye: vision, IOP, slit-lamp exam, dilatation, surgery and glasses cards;
 * - general: general exam and one free-text systemic examination box.
 */
export type ConsultLayout = 'gastro' | 'eye' | 'general';

/** Which group of the bundled ICD-10 list comes first in the picker; null = no specialty group yet. */
export type Icd10Group =
  'gastro' | 'eye' | 'urology' | 'skin' | 'obgyn' | 'pain' | 'ortho' | 'child' | 'medicine';

export interface SpecialtyInfo {
  /** Queue header: "Gastro OPD". */
  opd: string;
  /** Visit record line: "By Dr X · Surgical gastro". */
  short: string;
  /** Letterhead under the doctor's name. */
  full: string;
  /** Inside the dictation prompt: "an Indian … clinic". */
  promptName: string;
  /** Seed patient tokens: G1, E1 … ("N" is taken by added patients, "R" by the Play reviewer). */
  tokenPrefix: string;
  layout: ConsultLayout;
  /** Photo types offered, first one preselected (DIG-94). */
  photoTypes: readonly PhotoType[];
  icd10Group: Icd10Group | null;
  /** DIG-123: the 0–10 pain score card in the consult and on the patient summary. */
  painScore: boolean;
  /** DIG-124: which side a diagnosis, procedure or Rx line can record (OD / OS / OU or left / right / both). */
  sides: SideStyle | null;
  /** DIG-124: recovery plans with milestones after surgery or injury. */
  recovery: boolean;
  /**
   * DIG-125: the full pregnancy card (record, edit, end). Every doctor sees the pregnant or
   * breastfeeding banner whatever this says.
   */
  pregnancyCard: boolean;
  /** DIG-119: length / height and head circumference in the consult, and the Growth card with centiles. */
  growth: boolean;
  /** DIG-120: the IAP immunisation record, the Immunisation card and the "Vaccines due" print section. */
  immunisation: boolean;
  /** DIG-121: the developmental milestones checklist and the Development card. */
  development: boolean;
  /** DIG-130: the IPSS prostate symptom score in the consult and the IPSS card. */
  ipss: boolean;
  /** DIG-134: PASI and DLQI in the consult and the Severity card. */
  skinSeverity: boolean;
  /** DIG-131: prostate, uroflowmetry and stone findings, and the Urology card with PSA. */
  urologyFindings: boolean;
  /** DIG-132: the reminder not to photograph intimate areas, on the photo controls. */
  intimatePhotoReminder: boolean;
  /** DIG-132: clinical photos compared by body site on the patient screen. */
  photoCompare: boolean;
  /** DIG-133: the lesion description card (morphology, colour, distribution, site). */
  lesions: boolean;
  /**
   * DIG-127: printout sections left off by default (section ids, e.g. "family-and-social-history"),
   * until the doctor saves their own choice. Required sections always print.
   */
  printHidden: readonly string[];
}

export const SPECIALTY: Record<Specialty, SpecialtyInfo> = {
  gastro: {
    opd: 'Gastro OPD',
    short: 'Surgical gastro',
    full: 'Surgical Gastroenterology',
    promptName: 'surgical gastroenterology',
    tokenPrefix: 'G',
    layout: 'gastro',
    photoTypes: ['sketch', 'other'],
    icd10Group: 'gastro',
    painScore: false,
    sides: null,
    recovery: false,
    pregnancyCard: false,
    growth: false,
    immunisation: false,
    development: false,
    ipss: false,
    skinSeverity: false,
    urologyFindings: false,
    intimatePhotoReminder: false,
    photoCompare: false,
    lesions: false,
    printHidden: [],
  },
  eye: {
    opd: 'Eye OPD',
    short: 'Ophthalmology',
    full: 'Ophthalmology',
    promptName: 'ophthalmology',
    tokenPrefix: 'E',
    layout: 'eye',
    photoTypes: ['fundus', 'slit_lamp', 'sketch', 'other'],
    icd10Group: 'eye',
    painScore: false,
    sides: 'eye',
    recovery: false,
    pregnancyCard: false,
    growth: false,
    immunisation: false,
    development: false,
    ipss: false,
    skinSeverity: false,
    urologyFindings: false,
    intimatePhotoReminder: false,
    photoCompare: false,
    lesions: false,
    printHidden: [],
  },
  general_medicine: {
    opd: 'Medicine OPD',
    short: 'General medicine',
    full: 'General Medicine',
    promptName: 'general medicine',
    tokenPrefix: 'M',
    layout: 'general',
    photoTypes: ['ecg', 'xray', 'sketch', 'other'],
    icd10Group: 'medicine',
    painScore: true,
    sides: null,
    recovery: false,
    pregnancyCard: false,
    growth: false,
    immunisation: false,
    development: false,
    ipss: false,
    skinSeverity: false,
    urologyFindings: false,
    intimatePhotoReminder: false,
    photoCompare: false,
    lesions: false,
    printHidden: [],
  },
  paediatrics: {
    opd: 'Paediatrics OPD',
    short: 'Paediatrics',
    full: 'Paediatrics',
    promptName: 'paediatrics',
    tokenPrefix: 'P',
    layout: 'general',
    photoTypes: ['sketch', 'xray', 'other'],
    icd10Group: 'child',
    painScore: false,
    sides: null,
    recovery: false,
    pregnancyCard: false,
    growth: true,
    immunisation: true,
    development: true,
    ipss: false,
    skinSeverity: false,
    urologyFindings: false,
    intimatePhotoReminder: false,
    photoCompare: false,
    lesions: false,
    printHidden: [],
  },
  orthopaedics: {
    opd: 'Ortho OPD',
    short: 'Orthopaedics',
    full: 'Orthopaedics',
    promptName: 'orthopaedics',
    tokenPrefix: 'O',
    layout: 'general',
    photoTypes: ['xray', 'wound', 'sketch', 'other'],
    icd10Group: 'ortho',
    painScore: true,
    sides: 'body',
    recovery: true,
    pregnancyCard: false,
    growth: false,
    immunisation: false,
    development: false,
    ipss: false,
    skinSeverity: false,
    urologyFindings: false,
    intimatePhotoReminder: false,
    photoCompare: false,
    lesions: false,
    printHidden: ['family-and-social-history'],
  },
  pain: {
    opd: 'Pain Clinic',
    short: 'Pain clinic',
    full: 'Pain Medicine',
    promptName: 'pain medicine',
    tokenPrefix: 'C',
    layout: 'general',
    photoTypes: ['xray', 'sketch', 'other'],
    icd10Group: 'pain',
    painScore: true,
    sides: 'body',
    recovery: false,
    pregnancyCard: false,
    growth: false,
    immunisation: false,
    development: false,
    ipss: false,
    skinSeverity: false,
    urologyFindings: false,
    intimatePhotoReminder: false,
    photoCompare: false,
    lesions: false,
    printHidden: ['family-and-social-history'],
  },
  gynaecology: {
    opd: 'Gynaec OPD',
    short: 'Obstetrics & gynaecology',
    full: 'Obstetrics & Gynaecology',
    promptName: 'obstetrics and gynaecology',
    tokenPrefix: 'W',
    layout: 'general',
    photoTypes: ['usg_report', 'sketch', 'other'],
    icd10Group: 'obgyn',
    painScore: false,
    sides: null,
    recovery: false,
    pregnancyCard: true,
    growth: false,
    immunisation: false,
    development: false,
    ipss: false,
    skinSeverity: false,
    urologyFindings: false,
    intimatePhotoReminder: false,
    photoCompare: false,
    lesions: false,
    printHidden: [],
  },
  // DIG-128: defaults until the doctors answer. Urology records the pain score (renal colic);
  // both record left / right / both (kidney, ureter, testis; skin lesions).
  urology: {
    opd: 'Urology OPD',
    short: 'Urology',
    full: 'Urology',
    promptName: 'urology',
    tokenPrefix: 'U',
    layout: 'general',
    photoTypes: ['sketch', 'other'],
    icd10Group: 'urology',
    painScore: true,
    sides: 'body',
    recovery: false,
    pregnancyCard: false,
    growth: false,
    immunisation: false,
    development: false,
    ipss: true,
    skinSeverity: false,
    urologyFindings: true,
    intimatePhotoReminder: true,
    photoCompare: false,
    lesions: false,
    printHidden: [],
  },
  dermatology: {
    opd: 'Skin OPD',
    short: 'Dermatology',
    full: 'Dermatology, Venereology & Leprosy',
    promptName: 'dermatology',
    tokenPrefix: 'D',
    layout: 'general',
    photoTypes: ['clinical', 'other', 'sketch'],
    icd10Group: 'skin',
    painScore: false,
    sides: 'body',
    recovery: false,
    pregnancyCard: false,
    growth: false,
    immunisation: false,
    development: false,
    ipss: false,
    skinSeverity: true,
    urologyFindings: false,
    intimatePhotoReminder: true,
    photoCompare: true,
    lesions: true,
    printHidden: [],
  },
};

/**
 * A doctor with no specialty (or one this app version doesn't know yet, e.g. an older phone after a
 * new specialty is added) gets the general lists, never gastro or eye.
 */
export const DEFAULT_SPECIALTY: Specialty = 'general_medicine';

export function specialtyOrDefault(s: string | null | undefined): Specialty {
  return s && s in SPECIALTY ? (s as Specialty) : DEFAULT_SPECIALTY;
}

export function specialtyInfo(s: string | null | undefined): SpecialtyInfo {
  return SPECIALTY[specialtyOrDefault(s)];
}
