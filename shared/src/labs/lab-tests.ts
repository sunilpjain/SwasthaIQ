/**
 * The standard lab test list (DIG-13): about 40 tests the prototype reads from lab reports, each
 * with a canonical code (stored in lab_values.test_code), the usual unit and the names labs print.
 * The synthetic report set (DIG-68) covers every test here; extraction (DIG-66) maps printed names
 * to these codes. Tests not in the list are kept as free text with code OTHER.
 */

export const LAB_PANELS = [
  'CBC',
  'LFT',
  'KFT',
  'Diabetes',
  'Lipids',
  'Thyroid',
  'Pancreas',
  'Viral markers',
  'Coagulation',
  'Stool',
  'Urine routine',
  // DIG-131: PSA for urology.
  'Tumour markers',
] as const;
export type LabPanel = (typeof LAB_PANELS)[number];

export interface LabTest {
  /** Canonical code, e.g. ALT, HBA1C. Matches the codes already used in the seed data. */
  code: string;
  /** Display name. */
  name: string;
  panel: LabPanel;
  /** Usual unit; empty for ratios and qualitative tests. */
  unit: string;
  /** Qualitative tests report a word (Reactive, Nil, Positive) instead of a number. */
  qualitative?: true;
  /** Other names labs print for the same test (matched case-insensitively, ignoring punctuation). */
  aliases: readonly string[];
}

export const LAB_TESTS: readonly LabTest[] = [
  // CBC
  { code: 'HB', name: 'Haemoglobin', panel: 'CBC', unit: 'g/dL', aliases: ['Hemoglobin', 'Hb', 'Hgb'] },
  {
    code: 'WBC',
    name: 'Total leucocyte count',
    panel: 'CBC',
    unit: '/cumm',
    aliases: ['TLC', 'WBC count', 'Total WBC count', 'Total leukocyte count', 'White blood cells'],
  },
  {
    code: 'NEUT',
    name: 'Neutrophils',
    panel: 'CBC',
    unit: '%',
    aliases: ['Polymorphs', 'Neutrophil', 'Segmented neutrophils'],
  },
  { code: 'LYMPH', name: 'Lymphocytes', panel: 'CBC', unit: '%', aliases: ['Lymphocyte'] },
  {
    code: 'RBC',
    name: 'RBC count',
    panel: 'CBC',
    unit: 'million/cumm',
    aliases: ['Red blood cells', 'Total RBC count'],
  },
  {
    code: 'HCT',
    name: 'Haematocrit',
    panel: 'CBC',
    unit: '%',
    aliases: ['PCV', 'Packed cell volume', 'Hematocrit', 'HCT'],
  },
  { code: 'MCV', name: 'MCV', panel: 'CBC', unit: 'fL', aliases: ['Mean corpuscular volume'] },
  { code: 'PLT', name: 'Platelet count', panel: 'CBC', unit: 'lakh/cumm', aliases: ['Platelets', 'PLT'] },
  {
    code: 'ESR',
    name: 'ESR',
    panel: 'CBC',
    unit: 'mm/hr',
    aliases: ['Erythrocyte sedimentation rate', 'ESR (Westergren)'],
  },
  // LFT
  {
    code: 'TBIL',
    name: 'Bilirubin, total',
    panel: 'LFT',
    unit: 'mg/dL',
    aliases: ['Total bilirubin', 'S. Bilirubin total', 'Serum bilirubin (total)'],
  },
  {
    code: 'DBIL',
    name: 'Bilirubin, direct',
    panel: 'LFT',
    unit: 'mg/dL',
    aliases: ['Direct bilirubin', 'Conjugated bilirubin', 'S. Bilirubin direct'],
  },
  {
    code: 'AST',
    name: 'AST (SGOT)',
    panel: 'LFT',
    unit: 'U/L',
    aliases: ['SGOT', 'SGOT (AST)', 'AST/SGOT', 'AST'],
  },
  {
    code: 'ALT',
    name: 'ALT (SGPT)',
    panel: 'LFT',
    unit: 'U/L',
    aliases: ['SGPT', 'SGPT (ALT)', 'ALT/SGPT', 'ALT'],
  },
  {
    code: 'ALP',
    name: 'Alkaline phosphatase',
    panel: 'LFT',
    unit: 'U/L',
    aliases: ['ALP', 'Alk. phosphatase', 'S. Alkaline phosphatase'],
  },
  {
    code: 'GGT',
    name: 'Gamma GT',
    panel: 'LFT',
    unit: 'U/L',
    aliases: ['GGT', 'GGTP', 'Gamma glutamyl transferase'],
  },
  {
    code: 'TP',
    name: 'Total protein',
    panel: 'LFT',
    unit: 'g/dL',
    aliases: ['Total proteins', 'S. Protein total'],
  },
  { code: 'ALB', name: 'Albumin', panel: 'LFT', unit: 'g/dL', aliases: ['S. Albumin', 'Serum albumin'] },
  // KFT
  {
    code: 'UREA',
    name: 'Blood urea',
    panel: 'KFT',
    unit: 'mg/dL',
    aliases: ['Urea', 'S. Urea', 'Serum urea'],
  },
  {
    code: 'CREAT',
    name: 'Creatinine',
    panel: 'KFT',
    unit: 'mg/dL',
    aliases: ['S. Creatinine', 'Serum creatinine', 'Creatinine, serum'],
  },
  {
    code: 'UA',
    name: 'Uric acid',
    panel: 'KFT',
    unit: 'mg/dL',
    aliases: ['S. Uric acid', 'Serum uric acid'],
  },
  { code: 'NA', name: 'Sodium', panel: 'KFT', unit: 'mmol/L', aliases: ['Na+', 'S. Sodium', 'Serum sodium'] },
  {
    code: 'K',
    name: 'Potassium',
    panel: 'KFT',
    unit: 'mmol/L',
    aliases: ['K+', 'S. Potassium', 'Serum potassium'],
  },
  // Diabetes
  {
    code: 'FBS',
    name: 'Fasting blood sugar',
    panel: 'Diabetes',
    unit: 'mg/dL',
    aliases: ['FBS', 'Glucose, fasting', 'Fasting plasma glucose', 'FPG', 'Blood sugar (fasting)'],
  },
  {
    code: 'PPBS',
    name: 'Post-prandial blood sugar',
    panel: 'Diabetes',
    unit: 'mg/dL',
    aliases: ['PPBS', 'PP2BS', 'Glucose, post prandial', 'Blood sugar (PP)', 'Post prandial plasma glucose'],
  },
  {
    code: 'HBA1C',
    name: 'HbA1c',
    panel: 'Diabetes',
    unit: '%',
    aliases: ['Glycated haemoglobin', 'Glycosylated hemoglobin', 'Glycated hemoglobin', 'HbA1c'],
  },
  // Lipids
  {
    code: 'CHOL',
    name: 'Total cholesterol',
    panel: 'Lipids',
    unit: 'mg/dL',
    aliases: ['Cholesterol', 'Cholesterol, total', 'S. Cholesterol'],
  },
  {
    code: 'TG',
    name: 'Triglycerides',
    panel: 'Lipids',
    unit: 'mg/dL',
    aliases: ['Triglyceride', 'S. Triglycerides'],
  },
  {
    code: 'HDL',
    name: 'HDL cholesterol',
    panel: 'Lipids',
    unit: 'mg/dL',
    aliases: ['HDL', 'HDL-C', 'Cholesterol, HDL', 'HDL cholesterol (direct)'],
  },
  {
    code: 'LDL',
    name: 'LDL cholesterol',
    panel: 'Lipids',
    unit: 'mg/dL',
    aliases: ['LDL', 'LDL-C', 'Cholesterol, LDL', 'LDL cholesterol (calculated)'],
  },
  // Thyroid
  {
    code: 'TSH',
    name: 'TSH',
    panel: 'Thyroid',
    unit: 'µIU/mL',
    aliases: ['Thyroid stimulating hormone', 'TSH (ultrasensitive)', 'S. TSH'],
  },
  // Pancreas
  {
    code: 'AMYLASE',
    name: 'Amylase',
    panel: 'Pancreas',
    unit: 'U/L',
    aliases: ['Serum amylase', 'S. Amylase'],
  },
  { code: 'LIPASE', name: 'Lipase', panel: 'Pancreas', unit: 'U/L', aliases: ['Serum lipase', 'S. Lipase'] },
  // Viral markers
  {
    code: 'HBSAG',
    name: 'HBsAg',
    panel: 'Viral markers',
    unit: '',
    qualitative: true,
    aliases: ['Hepatitis B surface antigen', 'HBsAg (rapid)', 'Australia antigen'],
  },
  {
    code: 'HCV',
    name: 'Anti-HCV',
    panel: 'Viral markers',
    unit: '',
    qualitative: true,
    aliases: ['HCV antibody', 'Anti HCV antibody', 'Hepatitis C antibody'],
  },
  {
    code: 'HIV',
    name: 'HIV 1 & 2 antibodies',
    panel: 'Viral markers',
    unit: '',
    qualitative: true,
    aliases: ['HIV I & II', 'HIV 1 and 2', 'Anti-HIV 1 & 2', 'HIV'],
  },
  // Coagulation
  {
    code: 'PT',
    name: 'Prothrombin time',
    panel: 'Coagulation',
    unit: 'sec',
    aliases: ['PT', 'PT (patient)', 'Prothrombin time (test)'],
  },
  {
    code: 'INR',
    name: 'INR',
    panel: 'Coagulation',
    unit: '',
    aliases: ['International normalised ratio', 'PT-INR'],
  },
  // Stool
  {
    code: 'FOBT',
    name: 'Stool occult blood',
    panel: 'Stool',
    unit: '',
    qualitative: true,
    aliases: ['Occult blood', 'Faecal occult blood', 'FOBT', 'Stool for occult blood'],
  },
  // Tumour markers (DIG-131)
  {
    code: 'PSA',
    name: 'PSA (total)',
    panel: 'Tumour markers',
    unit: 'ng/mL',
    aliases: ['PSA', 'Total PSA', 'Prostate specific antigen', 'Prostate specific antigen, total', 'S. PSA'],
  },
  // Urine routine
  {
    code: 'U_PROTEIN',
    name: 'Urine protein',
    panel: 'Urine routine',
    unit: '',
    qualitative: true,
    aliases: ['Albumin (urine)', 'Urine albumin', 'Protein'],
  },
  {
    code: 'U_GLUCOSE',
    name: 'Urine sugar',
    panel: 'Urine routine',
    unit: '',
    qualitative: true,
    aliases: ['Urine glucose', 'Sugar (urine)', 'Glucose (urine)', 'Sugar'],
  },
  {
    code: 'U_PUS',
    name: 'Pus cells',
    panel: 'Urine routine',
    unit: '/hpf',
    aliases: ['Pus cells (urine)', 'WBC (urine)', 'Leucocytes (urine)'],
  },
];

/** Code for tests that aren't in the list; the printed name is kept as free text. */
export const OTHER_LAB_CODE = 'OTHER';

const byCode = new Map(LAB_TESTS.map((t) => [t.code, t]));

export function labTestByCode(code: string): LabTest | undefined {
  return byCode.get(code);
}

/** Lower-case, drop punctuation and repeated spaces: "S. Bilirubin (Total)" → "s bilirubin total". */
export function normaliseLabName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9+&]+/g, ' ')
    .trim();
}

const byName = new Map<string, string>();
for (const t of LAB_TESTS) {
  for (const n of [t.name, t.code, ...t.aliases]) byName.set(normaliseLabName(n), t.code);
}

/**
 * Exact (normalised) name match to a canonical code, or OTHER. Deliberately simple and
 * deterministic; the extraction step (DIG-66) may add context such as the panel heading.
 */
export function matchLabTestName(printedName: string): string {
  return byName.get(normaliseLabName(printedName)) ?? OTHER_LAB_CODE;
}
