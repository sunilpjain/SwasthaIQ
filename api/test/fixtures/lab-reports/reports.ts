/**
 * DIG-68: the synthetic lab report set. Ten reports for the seed patients, in three layouts from
 * three fictitious labs, covering every test in the standard list (shared LAB_TESTS) with abnormal
 * values and repeat tests for trends. This file is the source of truth: the generator renders the
 * PDFs / photos from it and writes answer-key.json, the expected values for the extraction
 * benchmark (DIG-66). Everything here is made up. No real patient, lab or doctor data.
 *
 * Regenerate: see README.md in this folder.
 */

export type LabLayout = 'A' | 'B' | 'C';

export interface SyntheticLabValue {
  /** Canonical code from LAB_TESTS, or OTHER for tests outside the list (kept as free text). */
  code: string;
  /** The name exactly as printed on the report. */
  printedName: string;
  /** As printed, e.g. "81", "Non-reactive", "2-4". */
  value: string;
  unit: string;
  /** Reference range as printed; empty when the report prints none. */
  ref: string;
  /** High/Low as the expected extraction result (layout C prints only "*"). */
  flag?: 'H' | 'L';
  /** For qualitative results (Reactive, Positive, ++): outside normal although there is no H/L. */
  abnormal?: true;
  /**
   * The printed name alone maps to another test; only the section heading tells them apart
   * (e.g. "Albumin" under URINE ROUTINE is urine protein, not serum albumin).
   */
  needsContext?: true;
}

export interface SyntheticLabSection {
  heading: string;
  /** Start this section on a new page (multi-page reports). */
  newPage?: true;
  values: SyntheticLabValue[];
}

export interface SyntheticLabReport {
  id: string;
  /** Seed patient token (api/src/seed/seed-data.ts). */
  patientToken: string;
  patientName: string;
  ageYears: number;
  sex: 'M' | 'F';
  layout: LabLayout;
  /** pdf: a lab PDF; photo: a phone photo of the printed report (JPG per page). */
  format: 'pdf' | 'photo';
  sampleId: string;
  /** Local (IST) times as printed, ISO without zone. */
  collectedAt: string;
  reportedAt: string;
  referredBy: string;
  sections: SyntheticLabSection[];
  remarks?: string;
}

export interface LabLayoutStyle {
  labName: string;
  /** Second letterhead line. */
  tagline: string;
}

/** Three fictitious labs, one per layout. */
export const LAB_LAYOUTS: Record<LabLayout, LabLayoutStyle> = {
  A: { labName: 'Sunrise Diagnostics', tagline: 'NABL-style sample letterhead · fictitious laboratory' },
  B: { labName: 'Tapi Pathology Lab', tagline: 'Fictitious laboratory · computer generated report' },
  C: { labName: 'Navkar Path Lab', tagline: 'Fictitious laboratory · test document' },
};

export const SYNTHETIC_NOTICE =
  'SYNTHETIC TEST DOCUMENT · not a real lab report · fictitious patient and laboratory';

const DR_SAIYAM = 'Dr. Saiyam Shah';
const DR_SAMRADNYEE = 'Dr. Samradnyee Shah';
const NON_REACTIVE = 'Non-reactive';

export const SYNTHETIC_LAB_REPORTS: SyntheticLabReport[] = [
  {
    id: 'LR01',
    patientToken: 'G3',
    patientName: 'Imran Shaikh',
    ageYears: 38,
    sex: 'M',
    layout: 'A',
    format: 'pdf',
    sampleId: 'SD-261110-0412',
    collectedAt: '2026-11-10T08:35',
    reportedAt: '2026-11-10T16:20',
    referredBy: DR_SAIYAM,
    sections: [
      {
        heading: 'LIVER FUNCTION TEST (LFT)',
        values: [
          { code: 'TBIL', printedName: 'Bilirubin, Total', value: '0.9', unit: 'mg/dL', ref: '0.3 - 1.2' },
          { code: 'DBIL', printedName: 'Bilirubin, Direct', value: '0.2', unit: 'mg/dL', ref: '0.0 - 0.3' },
          { code: 'AST', printedName: 'SGOT (AST)', value: '49', unit: 'U/L', ref: '5 - 40', flag: 'H' },
          { code: 'ALT', printedName: 'SGPT (ALT)', value: '81', unit: 'U/L', ref: '7 - 56', flag: 'H' },
          { code: 'ALP', printedName: 'Alkaline Phosphatase', value: '102', unit: 'U/L', ref: '44 - 147' },
          { code: 'GGT', printedName: 'GGT', value: '72', unit: 'U/L', ref: '8 - 61', flag: 'H' },
          { code: 'TP', printedName: 'Total Protein', value: '7.2', unit: 'g/dL', ref: '6.4 - 8.3' },
          { code: 'ALB', printedName: 'Albumin', value: '4.3', unit: 'g/dL', ref: '3.5 - 5.2' },
          { code: 'OTHER', printedName: 'Globulin', value: '2.9', unit: 'g/dL', ref: '2.0 - 3.5' },
          { code: 'OTHER', printedName: 'A/G Ratio', value: '1.48', unit: '', ref: '1.0 - 2.1' },
        ],
      },
      {
        heading: 'LIPID PROFILE',
        values: [
          {
            code: 'CHOL',
            printedName: 'Cholesterol, Total',
            value: '228',
            unit: 'mg/dL',
            ref: '< 200',
            flag: 'H',
          },
          { code: 'TG', printedName: 'Triglycerides', value: '236', unit: 'mg/dL', ref: '< 150', flag: 'H' },
          {
            code: 'HDL',
            printedName: 'HDL Cholesterol (Direct)',
            value: '36',
            unit: 'mg/dL',
            ref: '> 40',
            flag: 'L',
          },
          {
            code: 'LDL',
            printedName: 'LDL Cholesterol (Calculated)',
            value: '145',
            unit: 'mg/dL',
            ref: '< 100',
            flag: 'H',
          },
          {
            code: 'OTHER',
            printedName: 'VLDL Cholesterol',
            value: '47',
            unit: 'mg/dL',
            ref: '< 30',
            flag: 'H',
          },
        ],
      },
    ],
    remarks: 'Fasting sample. Raised transaminases and GGT with dyslipidaemia. Correlate clinically.',
  },
  {
    id: 'LR02',
    patientToken: 'G3',
    patientName: 'Imran Shaikh',
    ageYears: 38,
    sex: 'M',
    layout: 'B',
    format: 'photo',
    sampleId: 'TPL/26/11/2231',
    collectedAt: '2026-11-26T09:10',
    reportedAt: '2026-11-26T18:45',
    referredBy: DR_SAIYAM,
    sections: [
      {
        heading: 'LIVER PANEL (REPEAT)',
        values: [
          { code: 'TBIL', printedName: 'S. Bilirubin Total', value: '0.8', unit: 'mg/dL', ref: '0.2–1.2' },
          { code: 'AST', printedName: 'SGOT', value: '41', unit: 'U/L', ref: '0–35', flag: 'H' },
          { code: 'ALT', printedName: 'SGPT', value: '64', unit: 'U/L', ref: '0–45', flag: 'H' },
          { code: 'GGT', printedName: 'GGTP', value: '58', unit: 'U/L', ref: '0–55', flag: 'H' },
        ],
      },
    ],
    remarks: 'Repeat sample as advised.',
  },
  {
    id: 'LR03',
    patientToken: 'G6',
    patientName: 'Harish Mehta',
    ageYears: 67,
    sex: 'M',
    layout: 'C',
    format: 'pdf',
    sampleId: 'NPL 11-0877',
    collectedAt: '2026-11-14T08:05',
    reportedAt: '2026-11-14T19:30',
    referredBy: DR_SAIYAM,
    sections: [
      {
        heading: 'PANCREATIC ENZYMES',
        values: [
          { code: 'AMYLASE', printedName: 'S. Amylase', value: '118', unit: 'U/L', ref: '28-100', flag: 'H' },
          { code: 'LIPASE', printedName: 'S. Lipase', value: '172', unit: 'U/L', ref: '0-160', flag: 'H' },
        ],
      },
      {
        heading: 'DIABETIC PROFILE',
        values: [
          {
            code: 'FBS',
            printedName: 'Glucose, Fasting',
            value: '142',
            unit: 'mg/dL',
            ref: '70-100',
            flag: 'H',
          },
          {
            code: 'PPBS',
            printedName: 'Glucose, Post Prandial',
            value: '214',
            unit: 'mg/dL',
            ref: '70-140',
            flag: 'H',
          },
          {
            code: 'HBA1C',
            printedName: 'Glycated Haemoglobin',
            value: '7.6',
            unit: '%',
            ref: '4.0-5.6',
            flag: 'H',
          },
          { code: 'OTHER', printedName: 'Mean Blood Glucose (est.)', value: '171', unit: 'mg/dL', ref: '' },
        ],
      },
      {
        heading: 'RENAL FUNCTION TEST',
        newPage: true,
        values: [
          { code: 'UREA', printedName: 'Blood Urea', value: '46', unit: 'mg/dL', ref: '15-40', flag: 'H' },
          {
            code: 'CREAT',
            printedName: 'S. Creatinine',
            value: '1.4',
            unit: 'mg/dL',
            ref: '0.7-1.3',
            flag: 'H',
          },
          { code: 'UA', printedName: 'S. Uric Acid', value: '6.1', unit: 'mg/dL', ref: '3.5-7.2' },
          { code: 'NA', printedName: 'S. Sodium', value: '138', unit: 'mmol/L', ref: '135-145' },
          { code: 'K', printedName: 'S. Potassium', value: '5.3', unit: 'mmol/L', ref: '3.5-5.1', flag: 'H' },
        ],
      },
    ],
    remarks: 'Values marked * are outside the reference range.',
  },
  {
    id: 'LR04',
    patientToken: 'E2',
    patientName: 'Nilesh Rana',
    ageYears: 55,
    sex: 'M',
    layout: 'B',
    format: 'photo',
    sampleId: 'TPL/26/11/1874',
    collectedAt: '2026-11-18T08:20',
    reportedAt: '2026-11-18T17:05',
    referredBy: DR_SAMRADNYEE,
    sections: [
      {
        heading: 'DIABETIC PROFILE',
        values: [
          { code: 'FBS', printedName: 'FBS', value: '131', unit: 'mg/dL', ref: '70–100', flag: 'H' },
          { code: 'PPBS', printedName: 'PP2BS', value: '188', unit: 'mg/dL', ref: '70–140', flag: 'H' },
          { code: 'HBA1C', printedName: 'HbA1c', value: '7.9', unit: '%', ref: '4.0–5.6', flag: 'H' },
        ],
      },
      {
        heading: 'LIPID PROFILE',
        values: [
          { code: 'CHOL', printedName: 'Cholesterol', value: '182', unit: 'mg/dL', ref: '< 200' },
          { code: 'TG', printedName: 'Triglyceride', value: '168', unit: 'mg/dL', ref: '< 150', flag: 'H' },
          { code: 'HDL', printedName: 'HDL-C', value: '42', unit: 'mg/dL', ref: '> 40' },
          { code: 'LDL', printedName: 'LDL-C', value: '106', unit: 'mg/dL', ref: '< 100', flag: 'H' },
        ],
      },
      {
        heading: 'RENAL',
        values: [
          { code: 'CREAT', printedName: 'Creatinine, serum', value: '1.1', unit: 'mg/dL', ref: '0.7–1.3' },
        ],
      },
    ],
  },
  {
    id: 'LR05',
    patientToken: 'E1',
    patientName: 'Kantaben Shah',
    ageYears: 68,
    sex: 'F',
    layout: 'C',
    format: 'pdf',
    sampleId: 'NPL 11-1102',
    collectedAt: '2026-11-20T07:50',
    reportedAt: '2026-11-20T18:10',
    referredBy: DR_SAMRADNYEE,
    sections: [
      {
        heading: 'BLOOD SUGAR',
        values: [
          {
            code: 'FBS',
            printedName: 'Fasting Plasma Glucose',
            value: '156',
            unit: 'mg/dL',
            ref: '70-100',
            flag: 'H',
          },
          {
            code: 'PPBS',
            printedName: 'Post Prandial Plasma Glucose',
            value: '236',
            unit: 'mg/dL',
            ref: '70-140',
            flag: 'H',
          },
          { code: 'HBA1C', printedName: 'HbA1c', value: '8.6', unit: '%', ref: '4.0-5.6', flag: 'H' },
        ],
      },
      {
        heading: 'KIDNEY FUNCTION',
        values: [
          { code: 'CREAT', printedName: 'S. Creatinine', value: '1.0', unit: 'mg/dL', ref: '0.6-1.1' },
          { code: 'UREA', printedName: 'Blood Urea', value: '34', unit: 'mg/dL', ref: '15-40' },
        ],
      },
      {
        heading: 'URINE ROUTINE',
        values: [
          { code: 'OTHER', printedName: 'Colour', value: 'Pale yellow', unit: '', ref: 'Pale yellow' },
          {
            code: 'U_PROTEIN',
            printedName: 'Albumin',
            value: 'Trace',
            unit: '',
            ref: 'Nil',
            abnormal: true,
            needsContext: true,
          },
          { code: 'U_GLUCOSE', printedName: 'Sugar', value: '++', unit: '', ref: 'Nil', abnormal: true },
          { code: 'U_PUS', printedName: 'Pus Cells', value: '2-4', unit: '/hpf', ref: '0-5' },
        ],
      },
    ],
    remarks: 'Values marked * are outside the reference range.',
  },
  {
    id: 'LR06',
    patientToken: 'G2',
    patientName: 'Meena Patel',
    ageYears: 45,
    sex: 'F',
    layout: 'A',
    format: 'pdf',
    sampleId: 'SD-261105-0198',
    collectedAt: '2026-11-05T09:00',
    reportedAt: '2026-11-05T17:40',
    referredBy: DR_SAIYAM,
    sections: [
      {
        heading: 'COMPLETE BLOOD COUNT (CBC)',
        values: [
          {
            code: 'HB',
            printedName: 'Haemoglobin',
            value: '11.2',
            unit: 'g/dL',
            ref: '12.0 - 15.0',
            flag: 'L',
          },
          {
            code: 'WBC',
            printedName: 'Total Leucocyte Count',
            value: '7800',
            unit: '/cumm',
            ref: '4000 - 11000',
          },
          { code: 'NEUT', printedName: 'Neutrophils', value: '64', unit: '%', ref: '40 - 80' },
          { code: 'LYMPH', printedName: 'Lymphocytes', value: '28', unit: '%', ref: '20 - 40' },
          { code: 'RBC', printedName: 'RBC Count', value: '4.1', unit: 'million/cumm', ref: '3.8 - 4.8' },
          { code: 'HCT', printedName: 'PCV', value: '34.5', unit: '%', ref: '36 - 46', flag: 'L' },
          { code: 'MCV', printedName: 'MCV', value: '84', unit: 'fL', ref: '83 - 101' },
          { code: 'OTHER', printedName: 'MCH', value: '27.3', unit: 'pg', ref: '27 - 32' },
          { code: 'PLT', printedName: 'Platelet Count', value: '2.6', unit: 'lakh/cumm', ref: '1.5 - 4.1' },
          { code: 'ESR', printedName: 'ESR (Westergren)', value: '18', unit: 'mm/hr', ref: '0 - 20' },
        ],
      },
      {
        heading: 'LIVER FUNCTION TEST (LFT)',
        newPage: true,
        values: [
          {
            code: 'TBIL',
            printedName: 'Bilirubin, Total',
            value: '1.6',
            unit: 'mg/dL',
            ref: '0.3 - 1.2',
            flag: 'H',
          },
          {
            code: 'DBIL',
            printedName: 'Bilirubin, Direct',
            value: '0.5',
            unit: 'mg/dL',
            ref: '0.0 - 0.3',
            flag: 'H',
          },
          { code: 'AST', printedName: 'SGOT (AST)', value: '38', unit: 'U/L', ref: '5 - 40' },
          { code: 'ALT', printedName: 'SGPT (ALT)', value: '44', unit: 'U/L', ref: '7 - 56' },
          {
            code: 'ALP',
            printedName: 'Alkaline Phosphatase',
            value: '168',
            unit: 'U/L',
            ref: '44 - 147',
            flag: 'H',
          },
          { code: 'GGT', printedName: 'GGT', value: '74', unit: 'U/L', ref: '8 - 61', flag: 'H' },
        ],
      },
      {
        heading: 'COAGULATION PROFILE',
        values: [
          {
            code: 'PT',
            printedName: 'Prothrombin Time (Test)',
            value: '13.4',
            unit: 'sec',
            ref: '11.0 - 14.0',
          },
          { code: 'INR', printedName: 'INR', value: '1.05', unit: '', ref: '0.8 - 1.2' },
        ],
      },
      {
        heading: 'SEROLOGY',
        values: [
          { code: 'HBSAG', printedName: 'HBsAg', value: NON_REACTIVE, unit: '', ref: NON_REACTIVE },
          { code: 'HCV', printedName: 'Anti HCV Antibody', value: NON_REACTIVE, unit: '', ref: NON_REACTIVE },
          { code: 'HIV', printedName: 'HIV I & II', value: NON_REACTIVE, unit: '', ref: NON_REACTIVE },
        ],
      },
    ],
    remarks: 'Pre-operative profile. Mild anaemia; cholestatic pattern on LFT. Correlate clinically.',
  },
  {
    id: 'LR07',
    patientToken: 'G4',
    patientName: 'Jignesh Modi',
    ageYears: 61,
    sex: 'M',
    layout: 'B',
    format: 'pdf',
    sampleId: 'TPL/26/11/0655',
    collectedAt: '2026-11-07T08:40',
    reportedAt: '2026-11-07T16:55',
    referredBy: DR_SAIYAM,
    sections: [
      {
        heading: 'RENAL FUNCTION & ELECTROLYTES',
        values: [
          { code: 'UREA', printedName: 'Urea', value: '38', unit: 'mg/dL', ref: '15–45' },
          { code: 'CREAT', printedName: 'Creatinine, serum', value: '1.2', unit: 'mg/dL', ref: '0.7–1.3' },
          { code: 'UA', printedName: 'Uric acid', value: '7.8', unit: 'mg/dL', ref: '3.5–7.2', flag: 'H' },
          { code: 'NA', printedName: 'Na+', value: '132', unit: 'mmol/L', ref: '135–145', flag: 'L' },
          { code: 'K', printedName: 'K+', value: '4.4', unit: 'mmol/L', ref: '3.5–5.1' },
        ],
      },
      {
        heading: 'LIPID PROFILE',
        values: [
          { code: 'CHOL', printedName: 'Cholesterol, Total', value: '196', unit: 'mg/dL', ref: '< 200' },
          { code: 'TG', printedName: 'Triglycerides', value: '142', unit: 'mg/dL', ref: '< 150' },
          { code: 'HDL', printedName: 'HDL', value: '44', unit: 'mg/dL', ref: '> 40' },
          { code: 'LDL', printedName: 'LDL', value: '124', unit: 'mg/dL', ref: '< 100', flag: 'H' },
        ],
      },
      {
        heading: 'THYROID',
        values: [
          {
            code: 'TSH',
            printedName: 'TSH (Ultrasensitive)',
            value: '5.9',
            unit: 'µIU/mL',
            ref: '0.4–4.5',
            flag: 'H',
          },
        ],
      },
      // DIG-131: PSA for urology.
      {
        heading: 'TUMOUR MARKER',
        values: [
          {
            code: 'PSA',
            printedName: 'Prostate Specific Antigen (Total)',
            value: '4.8',
            unit: 'ng/mL',
            ref: '0–4.0',
            flag: 'H',
          },
        ],
      },
    ],
  },
  {
    id: 'LR08',
    patientToken: 'G1',
    patientName: 'Rakesh Desai',
    ageYears: 52,
    sex: 'M',
    layout: 'C',
    format: 'photo',
    sampleId: 'NPL 11-0611',
    collectedAt: '2026-11-12T10:15',
    reportedAt: '2026-11-12T18:00',
    referredBy: DR_SAIYAM,
    sections: [
      {
        heading: 'HAEMOGRAM',
        values: [
          { code: 'HB', printedName: 'Hemoglobin', value: '10.8', unit: 'g/dL', ref: '13.0-17.0', flag: 'L' },
          { code: 'WBC', printedName: 'TLC', value: '6900', unit: '/cumm', ref: '4000-11000' },
          { code: 'PLT', printedName: 'Platelets', value: '3.1', unit: 'lakh/cumm', ref: '1.5-4.1' },
          { code: 'MCV', printedName: 'MCV', value: '74', unit: 'fL', ref: '83-101', flag: 'L' },
          { code: 'ESR', printedName: 'ESR', value: '12', unit: 'mm/hr', ref: '0-15' },
        ],
      },
      {
        heading: 'STOOL EXAMINATION',
        values: [
          { code: 'OTHER', printedName: 'Colour', value: 'Dark brown', unit: '', ref: 'Brown' },
          {
            code: 'FOBT',
            printedName: 'Occult Blood',
            value: 'Positive',
            unit: '',
            ref: 'Negative',
            abnormal: true,
          },
        ],
      },
    ],
    remarks: 'Values marked * are outside the reference range.',
  },
  {
    id: 'LR09',
    patientToken: 'G5',
    patientName: 'Komal Joshi',
    ageYears: 29,
    sex: 'F',
    layout: 'A',
    format: 'photo',
    sampleId: 'SD-261115-0733',
    collectedAt: '2026-11-15T09:25',
    reportedAt: '2026-11-15T15:10',
    referredBy: DR_SAIYAM,
    sections: [
      {
        heading: 'HAEMATOLOGY',
        values: [
          { code: 'HB', printedName: 'Hb', value: '12.6', unit: 'g/dL', ref: '12.0 - 15.0' },
          {
            code: 'WBC',
            printedName: 'WBC Count',
            value: '11800',
            unit: '/cumm',
            ref: '4000 - 11000',
            flag: 'H',
          },
          { code: 'NEUT', printedName: 'Polymorphs', value: '78', unit: '%', ref: '40 - 80' },
          { code: 'LYMPH', printedName: 'Lymphocyte', value: '18', unit: '%', ref: '20 - 40', flag: 'L' },
        ],
      },
      {
        heading: 'THYROID FUNCTION',
        values: [
          { code: 'TSH', printedName: 'TSH', value: '0.21', unit: 'µIU/mL', ref: '0.4 - 4.5', flag: 'L' },
        ],
      },
      {
        heading: 'URINE ROUTINE',
        values: [
          { code: 'U_GLUCOSE', printedName: 'Urine Glucose', value: 'Nil', unit: '', ref: 'Nil' },
          { code: 'U_PROTEIN', printedName: 'Protein', value: 'Nil', unit: '', ref: 'Nil' },
          { code: 'U_PUS', printedName: 'Pus Cells', value: '8-10', unit: '/hpf', ref: '0 - 5', flag: 'H' },
        ],
      },
    ],
  },
  {
    id: 'LR10',
    patientToken: 'E6',
    patientName: 'Ramesh Parmar',
    ageYears: 72,
    sex: 'M',
    layout: 'B',
    format: 'pdf',
    sampleId: 'TPL/26/11/2140',
    collectedAt: '2026-11-24T08:30',
    reportedAt: '2026-11-24T17:20',
    referredBy: DR_SAMRADNYEE,
    sections: [
      {
        heading: 'PRE-OPERATIVE PROFILE',
        values: [
          { code: 'FBS', printedName: 'Blood sugar (fasting)', value: '98', unit: 'mg/dL', ref: '70–100' },
          { code: 'PPBS', printedName: 'Blood sugar (PP)', value: '132', unit: 'mg/dL', ref: '70–140' },
          { code: 'HB', printedName: 'Hb', value: '13.1', unit: 'g/dL', ref: '13.5–17.5', flag: 'L' },
          { code: 'PT', printedName: 'Prothrombin time', value: '12.8', unit: 'sec', ref: '11–14' },
          { code: 'INR', printedName: 'PT-INR', value: '1.0', unit: '', ref: '0.8–1.2' },
        ],
      },
      {
        heading: 'SEROLOGY',
        values: [
          {
            code: 'HBSAG',
            printedName: 'Australia antigen',
            value: 'Non reactive',
            unit: '',
            ref: 'Non reactive',
          },
          {
            code: 'HCV',
            printedName: 'Hepatitis C antibody',
            value: 'Non reactive',
            unit: '',
            ref: 'Non reactive',
          },
          {
            code: 'HIV',
            printedName: 'Anti-HIV 1 & 2',
            value: 'Non reactive',
            unit: '',
            ref: 'Non reactive',
          },
        ],
      },
      {
        heading: 'URINE',
        values: [
          { code: 'U_GLUCOSE', printedName: 'Sugar (urine)', value: 'Absent', unit: '', ref: 'Absent' },
          { code: 'U_PROTEIN', printedName: 'Urine albumin', value: 'Absent', unit: '', ref: 'Absent' },
        ],
      },
    ],
    remarks: 'Fit for surgery from the laboratory point of view (sample text).',
  },
];

/** One expected value in the answer key. */
export interface AnswerKeyValue {
  code: string;
  printedName: string;
  value: string;
  /** Parsed number when the value is a plain number. */
  valueNum: number | null;
  unit: string;
  ref: string;
  flag: 'H' | 'L' | null;
  abnormal: boolean;
  page: number;
  section: string;
}

export interface AnswerKeyReport {
  id: string;
  files: string[];
  layout: LabLayout;
  format: 'pdf' | 'photo';
  patientToken: string;
  labName: string;
  reportDate: string;
  values: AnswerKeyValue[];
}

/** Pages in a report: 1 plus one per section that starts a new page. */
export function pageCount(r: SyntheticLabReport): number {
  return 1 + r.sections.filter((s) => s.newPage).length;
}

export function reportFiles(r: SyntheticLabReport): string[] {
  if (r.format === 'pdf') return [`${r.id}.pdf`];
  const n = pageCount(r);
  return Array.from({ length: n }, (_, i) => (n === 1 ? `${r.id}.jpg` : `${r.id}-p${i + 1}.jpg`));
}

/** The expected extraction result for the benchmark, derived from the report definitions. */
export function buildAnswerKey(reports: SyntheticLabReport[] = SYNTHETIC_LAB_REPORTS): AnswerKeyReport[] {
  return reports.map((r) => {
    let page = 1;
    const values: AnswerKeyValue[] = [];
    for (const s of r.sections) {
      if (s.newPage) page += 1;
      for (const v of s.values) {
        values.push({
          code: v.code,
          printedName: v.printedName,
          value: v.value,
          valueNum: /^\d+(\.\d+)?$/.test(v.value) ? Number(v.value) : null,
          unit: v.unit,
          ref: v.ref,
          flag: v.flag ?? null,
          abnormal: Boolean(v.flag || v.abnormal),
          page,
          section: s.heading,
        });
      }
    }
    return {
      id: r.id,
      files: reportFiles(r),
      layout: r.layout,
      format: r.format,
      patientToken: r.patientToken,
      labName: LAB_LAYOUTS[r.layout].labName,
      reportDate: r.reportedAt.slice(0, 10),
      values,
    };
  });
}
