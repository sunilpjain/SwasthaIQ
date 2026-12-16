/**
 * DIG-118: sample patients for the seven Sprint 5 doctors, five each. Tokens use the specialty's
 * prefix (M, C, O, P, W, U, D). ALL NAMES AND CLINICAL DETAILS ARE FICTIONAL; photos are drawn by a
 * script (seed-photos.ts). Never add real patient data here.
 *
 * Cross-specialty on purpose: W2 (third trimester) is also seen by General Medicine for her blood
 * pressure, and D2 (on isotretinoin) has a pregnancy recorded by Gynaecology, so the dermatologist
 * sees the pregnancy banner and the isotretinoin warning.
 */
import {
  ageDate,
  IAP_SCHEDULE,
  lesionsValue,
  stoneText,
  type BodySide,
  type Lesion,
  type PhotoSide,
  type BodySite,
  type PregnancyOutcome,
  type RecoveryTemplateId,
} from '@swasthyaiq/shared';
import type { SeedField, SeedPatient, SeedUsername, SeedVisit } from './seed-data';

/** "vitals.bp" → a seed field. */
const fields = (o: Record<string, string>): SeedField[] =>
  Object.entries(o).map(([k, value]) => {
    const [section, key] = k.split('.') as [string, string];
    return { section, key, value };
  });

/** The value of "recovery.plan" that the seed replaces with the patient's plan id. */
export const RECOVERY_PLAN_MARKER = '@recovery';

export interface SeedPregnancy {
  recordedBy: SeedUsername;
  lmp: string | null;
  scanEdd: string | null;
  gravida: number;
  para: number;
  living: number;
  abortions: number;
  normalDeliveries: number;
  caesareanDeliveries: number;
  risks: string[];
  outcome?: PregnancyOutcome;
  endedOn?: string;
  breastfeedingUntil?: string;
}

export interface SeedRecoveryPlan {
  doctor: SeedUsername;
  template: RecoveryTemplateId;
  side: BodySide | null;
  startDate: string;
}

export interface SeedDose {
  doseId: string;
  givenOn: string;
}

export interface SeedPhoto {
  /** Key in SEED_PHOTOS. */
  image: string;
  site: BodySite;
  side: PhotoSide | null;
}

/** Every dose due by this age (months), given on its first due day elsewhere. Doses timed after another dose are left out. */
export function dosesBy(dob: string, sex: 'M' | 'F', months: number, except: string[] = []): SeedDose[] {
  const limit = ageDate(dob, [months, 'm']);
  return IAP_SCHEDULE.filter((d) => !d.after && (!d.sex || d.sex === sex) && !d.optional)
    .filter((d) => !except.includes(d.id))
    .map((d) => ({ doseId: d.id, givenOn: ageDate(dob, d.from) }))
    .filter((d) => d.givenOn <= limit);
}

const lesion = (l: Partial<Lesion>): Lesion => ({
  morphology: [],
  colour: [],
  distribution: [],
  site: null,
  side: null,
  size: '',
  note: '',
  ...l,
});

/** PASI region scores "e,i,s,a". */
const pasi = (r: Partial<Record<'head' | 'upper' | 'trunk' | 'lower', [number, number, number, number]>>) =>
  Object.fromEntries(
    Object.entries(r).flatMap(([region, v]) =>
      (['e', 'i', 's', 'a'] as const).map((p, n) => [`pasi.${region}_${p}`, String(v[n])]),
    ),
  );
const dlqi = (...a: number[]) => Object.fromEntries(a.map((n, i) => [`dlqi.q${i + 1}`, String(n)]));
const ipss = (q: number[], qol: number) => ({
  ...Object.fromEntries(q.map((n, i) => [`ipss.q${i + 1}`, String(n)])),
  'ipss.qol': String(qol),
});

const LAB_A = 'Sunrise Diagnostics (fictitious)';
const LAB_B = 'Tapi Pathology Lab (fictitious)';

const OD = '1-0-0-0';
const BD = '1-0-0-1';
const HS = '0-0-0-1';
const TDS = '1-1-0-1';

const C1_DOB = '2026-06-10';
const C2_DOB = '2024-11-02';
const C3_DOB = '2018-08-15';
const C4_DOB = '2022-09-20';

export const SPECIALTY_PATIENTS: SeedPatient[] = [
  // ---------------- General Medicine (Dr. Stuti Shah)
  {
    token: 'M1',
    fullName: 'Mahesh Patel',
    ageYears: 58,
    sex: 'M',
    phone: '90000 40001',
    doctor: 'stuti',
    reason: 'Diabetes and BP review with reports',
    conditions: ['Type 2 diabetes', 'Hypertension'],
  },
  {
    token: 'M2',
    fullName: 'Sunita Desai',
    ageYears: 46,
    sex: 'F',
    phone: '90000 40002',
    doctor: 'stuti',
    reason: 'Thyroid review, tiredness',
    conditions: ['Hypothyroidism'],
  },
  {
    token: 'M3',
    fullName: 'Farhan Qureshi',
    ageYears: 34,
    sex: 'M',
    phone: '90000 40003',
    doctor: 'stuti',
    reason: 'Cough and fever for 3 days',
    allergies: ['Penicillin'],
  },
  {
    token: 'M4',
    fullName: 'Geeta Chauhan',
    ageYears: 63,
    sex: 'F',
    phone: '90000 40004',
    doctor: 'stuti',
    reason: 'Anaemia follow-up, repeat Hb',
    conditions: ['Iron deficiency anaemia'],
  },
  {
    token: 'M5',
    fullName: 'Kiran Bhatt',
    ageYears: 29,
    sex: 'F',
    phone: '90000 40005',
    doctor: 'stuti',
    reason: 'Fever with body ache, first visit',
  },

  // ---------------- Paediatrics (Dr. Ayesha Husenbasha Shaikh)
  {
    token: 'C1',
    fullName: 'Vihaan Rathod',
    ageYears: 0,
    dateOfBirth: C1_DOB,
    sex: 'M',
    guardianName: 'Pooja Rathod',
    phone: '90000 50001',
    doctor: 'ayesha',
    reason: '6-month check and vaccines',
    doses: dosesBy(C1_DOB, 'M', 4),
  },
  {
    token: 'C2',
    fullName: 'Anaya Iyer',
    ageYears: 2,
    dateOfBirth: C2_DOB,
    sex: 'F',
    guardianName: 'Lakshmi Iyer',
    phone: '90000 50002',
    doctor: 'ayesha',
    reason: 'Cold and cough; growth check',
    doses: dosesBy(C2_DOB, 'F', 18),
  },
  {
    token: 'C3',
    fullName: 'Aditya Kulkarni',
    ageYears: 8,
    dateOfBirth: C3_DOB,
    sex: 'M',
    guardianName: 'Sachin Kulkarni',
    phone: '90000 50003',
    doctor: 'ayesha',
    reason: 'Wheeze at night, asthma review',
    allergies: ['House dust mite'],
    conditions: ['Bronchial asthma'],
    doses: dosesBy(C3_DOB, 'M', 72),
  },
  {
    token: 'C4',
    fullName: 'Zoya Ansari',
    ageYears: 4,
    dateOfBirth: C4_DOB,
    sex: 'F',
    guardianName: 'Rukhsar Ansari',
    phone: '90000 50004',
    doctor: 'ayesha',
    reason: 'Loose stools for 2 days',
    doses: dosesBy(C4_DOB, 'F', 24),
  },
  {
    token: 'C5',
    fullName: 'Rudra Solanki',
    ageYears: 1,
    dateOfBirth: '2025-10-01',
    sex: 'M',
    guardianName: 'Divya Solanki',
    phone: '90000 50005',
    doctor: 'ayesha',
    reason: 'Fever since last night, first visit (no vaccine card yet)',
  },

  // ---------------- Orthopaedics (Dr. Rohan Nagare)
  {
    token: 'O1',
    fullName: 'Prakash Jadhav',
    ageYears: 66,
    sex: 'M',
    phone: '90000 60001',
    doctor: 'rohan',
    reason: 'Week 9 after right knee replacement',
    conditions: ['Osteoarthritis knee', 'Hypertension', 'Right total knee replacement'],
    recovery: { doctor: 'rohan', template: 'tkr', side: 'right', startDate: '2026-10-12' },
  },
  {
    token: 'O2',
    fullName: 'Neha Verma',
    ageYears: 41,
    sex: 'F',
    phone: '90000 60002',
    doctor: 'rohan',
    reason: 'Left knee pain on stairs',
    conditions: ['Osteoarthritis knee'],
  },
  {
    token: 'O3',
    fullName: 'Arjun Rao',
    ageYears: 24,
    sex: 'M',
    phone: '90000 60003',
    doctor: 'rohan',
    reason: 'Cast check, left wrist fracture',
    recovery: { doctor: 'rohan', template: 'fracture', side: 'left', startDate: '2026-11-20' },
  },
  {
    token: 'O4',
    fullName: 'Shabana Pathan',
    ageYears: 52,
    sex: 'F',
    phone: '90000 60004',
    doctor: 'rohan',
    reason: 'Right shoulder stiffness',
    conditions: ['Type 2 diabetes'],
  },
  {
    token: 'O5',
    fullName: 'Vikram Singh',
    ageYears: 35,
    sex: 'M',
    phone: '90000 60005',
    doctor: 'rohan',
    reason: 'Low back pain after lifting, first visit',
  },

  // ---------------- Pain Clinic (Dr. Ashit Mehta)
  {
    token: 'P1',
    fullName: 'Usha Joshi',
    ageYears: 59,
    sex: 'F',
    phone: '90000 70001',
    doctor: 'ashit',
    reason: 'Back and left leg pain, review after epidural',
    conditions: ['Lumbar disc prolapse L4-L5'],
  },
  {
    token: 'P2',
    fullName: 'Ramesh Gohil',
    ageYears: 64,
    sex: 'M',
    phone: '90000 70002',
    doctor: 'ashit',
    reason: 'Burning pain after shingles, review',
    conditions: ['Post-herpetic neuralgia', 'Type 2 diabetes'],
  },
  {
    token: 'P3',
    fullName: 'Fatima Sheikh',
    ageYears: 38,
    sex: 'F',
    phone: '90000 70003',
    doctor: 'ashit',
    reason: 'Headaches 6–8 a month',
    conditions: ['Migraine without aura'],
  },
  {
    token: 'P4',
    fullName: 'Dilip Thakkar',
    ageYears: 71,
    sex: 'M',
    phone: '90000 70004',
    doctor: 'ashit',
    reason: 'Both knees painful, wants to avoid surgery',
    allergies: ['Ibuprofen'],
    conditions: ['Osteoarthritis knee', 'CKD stage 3'],
  },
  {
    token: 'P5',
    fullName: 'Meera Nair',
    ageYears: 45,
    sex: 'F',
    phone: '90000 70005',
    doctor: 'ashit',
    reason: 'Neck pain into right arm, first visit',
  },

  // ---------------- Gynaecology (Dr. Maithili Nerlekar)
  {
    token: 'W1',
    fullName: 'Riya Shah',
    ageYears: 27,
    sex: 'F',
    phone: '90000 80001',
    doctor: 'maithili',
    reason: 'Pregnancy, 8 weeks: dating scan report',
    pregnancy: {
      recordedBy: 'maithili',
      lmp: '2026-10-20',
      scanEdd: '2027-07-29',
      gravida: 1,
      para: 0,
      living: 0,
      abortions: 0,
      normalDeliveries: 0,
      caesareanDeliveries: 0,
      risks: [],
    },
  },
  {
    token: 'W2',
    fullName: 'Pooja Mistry',
    ageYears: 31,
    sex: 'F',
    phone: '90000 80002',
    doctor: 'maithili',
    reason: 'Antenatal visit, 34 weeks; BP check',
    conditions: ['Previous caesarean section', 'Gestational hypertension'],
    pregnancy: {
      recordedBy: 'maithili',
      lmp: '2026-04-20',
      scanEdd: null,
      gravida: 2,
      para: 1,
      living: 1,
      abortions: 0,
      normalDeliveries: 0,
      caesareanDeliveries: 1,
      risks: ['Previous caesarean', 'Hypertension'],
    },
  },
  {
    token: 'W3',
    fullName: 'Anjali Pandya',
    ageYears: 33,
    sex: 'F',
    phone: '90000 80003',
    doctor: 'maithili',
    reason: 'Irregular periods, PCOS review',
    conditions: ['Polycystic ovary syndrome'],
  },
  {
    token: 'W4',
    fullName: 'Kavita Rathi',
    ageYears: 29,
    sex: 'F',
    phone: '90000 80004',
    doctor: 'maithili',
    reason: 'Postnatal check, 10 weeks after delivery',
    pregnancy: {
      recordedBy: 'maithili',
      lmp: '2025-12-29',
      scanEdd: null,
      gravida: 1,
      para: 1,
      living: 1,
      abortions: 0,
      normalDeliveries: 1,
      caesareanDeliveries: 0,
      risks: [],
      outcome: 'delivered',
      endedOn: '2026-10-05',
      breastfeedingUntil: '2027-04-05',
    },
  },
  {
    token: 'W5',
    fullName: 'Sneha Bhosale',
    ageYears: 24,
    sex: 'F',
    phone: '90000 80005',
    doctor: 'maithili',
    reason: 'Painful periods, first visit',
  },

  // ---------------- Urology (Dr. Omkar Sagade)
  {
    token: 'U1',
    fullName: 'Jayantilal Parekh',
    ageYears: 70,
    sex: 'M',
    phone: '90000 90001',
    doctor: 'omkar',
    reason: 'Prostate review with PSA and flow test',
    conditions: ['Benign prostatic hyperplasia', 'Hypertension'],
  },
  {
    token: 'U2',
    fullName: 'Kunal Mehra',
    ageYears: 36,
    sex: 'M',
    phone: '90000 90002',
    doctor: 'omkar',
    reason: 'Right ureteric stone, review with X-ray KUB',
    conditions: ['Right lower ureteric calculus'],
  },
  {
    token: 'U3',
    fullName: 'Hasmukh Vora',
    ageYears: 58,
    sex: 'M',
    phone: '90000 90003',
    doctor: 'omkar',
    reason: 'Raised PSA, repeat report',
  },
  {
    token: 'U4',
    fullName: 'Nirmala Shetty',
    ageYears: 48,
    sex: 'F',
    phone: '90000 90004',
    doctor: 'omkar',
    reason: 'Burning urine again, third time this year',
    allergies: ['Nitrofurantoin'],
    conditions: ['Recurrent urinary tract infection'],
  },
  {
    token: 'U5',
    fullName: 'Mohan Rawal',
    ageYears: 62,
    sex: 'M',
    phone: '90000 90005',
    doctor: 'omkar',
    reason: 'Blood in urine once, first visit',
  },

  // ---------------- Dermatology (Dr. S. Varsha)
  {
    token: 'D1',
    fullName: 'Sanjay Kapoor',
    ageYears: 44,
    sex: 'M',
    phone: '90000 91001',
    doctor: 'varsha',
    reason: 'Psoriasis review on methotrexate',
    conditions: ['Chronic plaque psoriasis'],
  },
  {
    token: 'D2',
    fullName: 'Nisha Agarwal',
    ageYears: 22,
    sex: 'F',
    phone: '90000 91002',
    doctor: 'varsha',
    reason: 'Acne follow-up on isotretinoin; says she is pregnant',
    conditions: ['Acne vulgaris'],
    pregnancy: {
      recordedBy: 'maithili',
      lmp: '2026-11-08',
      scanEdd: null,
      gravida: 1,
      para: 0,
      living: 0,
      abortions: 0,
      normalDeliveries: 0,
      caesareanDeliveries: 0,
      risks: [],
    },
  },
  {
    token: 'D3',
    fullName: 'Rahul Bansal',
    ageYears: 30,
    sex: 'M',
    phone: '90000 91003',
    doctor: 'varsha',
    reason: 'Itchy rash in groin and waist, not settling',
    conditions: ['Tinea corporis'],
  },
  {
    token: 'D4',
    fullName: 'Lata Menon',
    ageYears: 55,
    sex: 'F',
    phone: '90000 91004',
    doctor: 'varsha',
    reason: 'White patches on hands, review',
    conditions: ['Vitiligo'],
  },
  {
    token: 'D5',
    fullName: 'Aisha Khan',
    ageYears: 19,
    sex: 'F',
    phone: '90000 91005',
    doctor: 'varsha',
    reason: 'Hair fall for 3 months, first visit',
  },
];

export const SPECIALTY_VISITS: SeedVisit[] = [
  // ---------------- M1: diabetes and hypertension with trends
  {
    key: 'M1-v1',
    patient: 'M1',
    doctor: 'stuti',
    date: '2026-08-18',
    diagnosis: 'Type 2 diabetes mellitus without complications',
    icd10: 'E11.9',
    fields: fields({
      'complaint.chief_complaint':
        'Known diabetic 6 years, increased thirst and frequent urination for a month',
      'vitals.bp': '156/96',
      'vitals.pulse': '86',
      'vitals.weight_kg': '84',
      'exam.systemic': 'CVS S1 S2 normal, chest clear, no pedal oedema. Foot sensation intact',
    }),
    rx: [
      {
        brand: '',
        generic: 'metformin',
        form: 'Tablet (SR)',
        dose: '1',
        frequency: BD,
        timing: 'After food',
        duration: '1 month',
      },
      {
        brand: '',
        generic: 'glimepiride 1 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'Before breakfast',
        duration: '1 month',
      },
      {
        brand: '',
        generic: 'telmisartan 40 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '1 month',
      },
    ],
    advice: 'Walk 30 minutes daily. No sweets or sugary drinks. Check sugar at home twice a week.',
    investigations: [
      { name: 'HbA1c', code: 'HBA1C' },
      { name: 'Fasting blood sugar', code: 'FBS' },
      { name: 'Lipid profile', code: 'LDL' },
    ],
    labs: {
      date: '2026-08-18',
      labName: LAB_A,
      values: [
        { code: 'HBA1C', name: 'HbA1c', value: '9.4', unit: '%', ref: '4.0–5.6', flag: 'H' },
        { code: 'FBS', name: 'Fasting blood sugar', value: '188', unit: 'mg/dL', ref: '70–100', flag: 'H' },
        { code: 'LDL', name: 'LDL cholesterol', value: '148', unit: 'mg/dL', ref: '<100', flag: 'H' },
        { code: 'CREAT', name: 'Serum creatinine', value: '0.9', unit: 'mg/dL', ref: '0.7–1.3' },
      ],
    },
  },
  {
    key: 'M1-v2',
    patient: 'M1',
    doctor: 'stuti',
    date: '2026-10-13',
    diagnosis: 'Type 2 diabetes mellitus without complications',
    icd10: 'E11.9',
    fields: fields({
      'complaint.chief_complaint': 'Thirst better. Sugar at home 140–160 fasting',
      'vitals.bp': '142/88',
      'vitals.pulse': '80',
      'vitals.weight_kg': '82',
      'exam.systemic': 'CVS, RS normal',
    }),
    rx: [
      {
        brand: '',
        generic: 'metformin',
        form: 'Tablet (SR)',
        dose: '1',
        frequency: BD,
        timing: 'After food',
        duration: '2 months',
      },
      {
        brand: '',
        generic: 'glimepiride 1 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'Before breakfast',
        duration: '2 months',
      },
      {
        brand: '',
        generic: 'telmisartan 40 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '2 months',
      },
      {
        brand: '',
        generic: 'atorvastatin 10 mg',
        form: 'Tablet',
        dose: '1',
        frequency: HS,
        duration: '2 months',
      },
    ],
    labs: {
      date: '2026-10-12',
      labName: LAB_A,
      values: [
        { code: 'FBS', name: 'Fasting blood sugar', value: '146', unit: 'mg/dL', ref: '70–100', flag: 'H' },
        {
          code: 'PPBS',
          name: 'Post-prandial blood sugar',
          value: '212',
          unit: 'mg/dL',
          ref: '<140',
          flag: 'H',
        },
      ],
    },
  },
  {
    key: 'M1-v3',
    patient: 'M1',
    doctor: 'stuti',
    date: '2026-12-08',
    diagnosis: 'Type 2 diabetes mellitus without complications',
    icd10: 'E11.9',
    fields: fields({
      'complaint.chief_complaint': 'Feels well. Walking daily',
      'vitals.bp': '132/84',
      'vitals.pulse': '78',
      'vitals.weight_kg': '80',
      'exam.systemic': 'CVS, RS normal. No pedal oedema',
    }),
    rx: [
      {
        brand: '',
        generic: 'metformin',
        form: 'Tablet (SR)',
        dose: '1',
        frequency: BD,
        timing: 'After food',
        duration: '3 months',
      },
      {
        brand: '',
        generic: 'telmisartan 40 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '3 months',
      },
      {
        brand: '',
        generic: 'atorvastatin 10 mg',
        form: 'Tablet',
        dose: '1',
        frequency: HS,
        duration: '3 months',
      },
    ],
    advice: 'Glimepiride stopped. Continue walking. Repeat HbA1c in 3 months.',
    labs: {
      date: '2026-12-06',
      labName: LAB_A,
      values: [
        { code: 'HBA1C', name: 'HbA1c', value: '7.6', unit: '%', ref: '4.0–5.6', flag: 'H' },
        { code: 'FBS', name: 'Fasting blood sugar', value: '128', unit: 'mg/dL', ref: '70–100', flag: 'H' },
        { code: 'LDL', name: 'LDL cholesterol', value: '96', unit: 'mg/dL', ref: '<100' },
      ],
    },
  },
  // ---------------- M2: hypothyroidism
  {
    key: 'M2-v1',
    patient: 'M2',
    doctor: 'stuti',
    date: '2026-09-22',
    diagnosis: 'Hypothyroidism, unspecified',
    icd10: 'E03.9',
    fields: fields({
      'complaint.chief_complaint': 'Tiredness, weight gain and cold intolerance for 3 months',
      'vitals.bp': '124/80',
      'vitals.weight_kg': '71',
      'exam.general': 'Puffy face, dry skin',
    }),
    rx: [
      {
        brand: '',
        generic: 'levothyroxine 50 mcg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'Empty stomach, 30 min before breakfast',
        duration: '6 weeks',
      },
    ],
    labs: {
      date: '2026-09-20',
      labName: LAB_B,
      values: [{ code: 'TSH', name: 'TSH', value: '11.8', unit: 'µIU/mL', ref: '0.4–4.0', flag: 'H' }],
    },
  },
  {
    key: 'M2-v2',
    patient: 'M2',
    doctor: 'stuti',
    date: '2026-11-10',
    diagnosis: 'Hypothyroidism, unspecified',
    icd10: 'E03.9',
    fields: fields({
      'complaint.chief_complaint': 'Energy better, still some tiredness in the evening',
      'vitals.weight_kg': '69',
    }),
    rx: [
      {
        brand: '',
        generic: 'levothyroxine 75 mcg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'Empty stomach, 30 min before breakfast',
        duration: '6 weeks',
      },
    ],
    labs: {
      date: '2026-11-08',
      labName: LAB_B,
      values: [{ code: 'TSH', name: 'TSH', value: '6.2', unit: 'µIU/mL', ref: '0.4–4.0', flag: 'H' }],
    },
  },
  // ---------------- M3: acute illness earlier this year
  {
    key: 'M3-v1',
    patient: 'M3',
    doctor: 'stuti',
    date: '2026-07-14',
    diagnosis: 'Viral fever',
    icd10: 'B34.9',
    fields: fields({
      'complaint.chief_complaint': 'Fever 3 days with body ache',
      'vitals.temperature_f': '101.2',
      'vitals.bp': '118/76',
      'exam.systemic': 'Throat congested, chest clear',
    }),
    rx: [
      {
        brand: '',
        generic: 'paracetamol 650 mg',
        form: 'Tablet',
        dose: '1',
        frequency: TDS,
        timing: 'After food',
        duration: '3 days',
      },
    ],
    advice: 'Plenty of fluids. Come back if fever lasts beyond 5 days.',
  },
  // ---------------- M4: anaemia
  {
    key: 'M4-v1',
    patient: 'M4',
    doctor: 'stuti',
    date: '2026-10-06',
    diagnosis: 'Iron deficiency anaemia, unspecified',
    icd10: 'D50.9',
    fields: fields({
      'complaint.chief_complaint': 'Breathless on climbing stairs, weakness for 2 months',
      'vitals.bp': '112/70',
      'vitals.pulse': '98',
      'exam.general': 'Pallor ++',
    }),
    rx: [
      {
        brand: '',
        generic: 'ferrous ascorbate + folic acid',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'After lunch',
        duration: '2 months',
      },
    ],
    labs: {
      date: '2026-10-05',
      labName: LAB_B,
      values: [
        { code: 'HB', name: 'Haemoglobin', value: '8.9', unit: 'g/dL', ref: '12.0–15.0', flag: 'L' },
        { code: 'MCV', name: 'MCV', value: '68', unit: 'fL', ref: '80–100', flag: 'L' },
      ],
    },
  },
  {
    key: 'M4-v2',
    patient: 'M4',
    doctor: 'stuti',
    date: '2026-12-01',
    diagnosis: 'Iron deficiency anaemia, unspecified',
    icd10: 'D50.9',
    fields: fields({
      'complaint.chief_complaint': 'Less breathless. Taking iron regularly',
      'vitals.pulse': '84',
      'exam.general': 'Pallor +',
    }),
    rx: [
      {
        brand: '',
        generic: 'ferrous ascorbate + folic acid',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'After lunch',
        duration: '2 months',
      },
    ],
    labs: {
      date: '2026-11-29',
      labName: LAB_B,
      values: [
        { code: 'HB', name: 'Haemoglobin', value: '10.6', unit: 'g/dL', ref: '12.0–15.0', flag: 'L' },
        { code: 'MCV', name: 'MCV', value: '74', unit: 'fL', ref: '80–100', flag: 'L' },
      ],
    },
  },
  // ---------------- W2 also seen by General Medicine (cross-specialty)
  {
    key: 'W2-med1',
    patient: 'W2',
    doctor: 'stuti',
    date: '2026-11-30',
    diagnosis: 'Gestational hypertension',
    icd10: 'O13.3',
    fields: fields({
      'complaint.chief_complaint':
        'Referred by Dr. Maithili for BP 138/88 at 31 weeks. No headache or blurred vision',
      'vitals.bp': '136/86',
      'vitals.pulse': '88',
      'exam.systemic': 'CVS, RS normal. Mild pedal oedema',
    }),
    rx: [
      {
        brand: '',
        generic: 'labetalol 100 mg',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        duration: '2 weeks',
      },
    ],
    advice: 'Check BP at home every morning; come at once with headache, blurred vision or BP above 150/100.',
    investigations: [{ name: 'Urine protein' }, { name: 'Serum creatinine', code: 'CREAT' }],
  },

  // ---------------- C1: infant with growth, vaccines and milestones
  {
    key: 'C1-v1',
    patient: 'C1',
    doctor: 'ayesha',
    date: '2026-07-22',
    diagnosis: 'Routine child health examination',
    icd10: 'Z00.12',
    fields: fields({
      'complaint.chief_complaint': '6-week vaccines. Breastfed, feeding well',
      'vitals.weight_kg': '4.6',
      'vitals.length_cm': '55',
      'vitals.head_circ_cm': '38',
    }),
  },
  {
    key: 'C1-v2',
    patient: 'C1',
    doctor: 'ayesha',
    date: '2026-09-16',
    diagnosis: 'Routine child health examination',
    icd10: 'Z00.12',
    fields: fields({
      'complaint.chief_complaint': '14-week vaccines. Smiles, follows faces',
      'vitals.weight_kg': '6.1',
      'vitals.length_cm': '60.5',
      'vitals.head_circ_cm': '40.5',
      'development.sp_smile': 'yes:2',
      'development.ln_coo': 'yes:3',
      'development.gm_neck': 'yes:3',
      'development.sp_mother': 'yes:3',
    }),
    rx: [
      {
        brand: '',
        generic: 'vitamin D3 400 IU',
        form: 'Oral drops',
        dose: '1 ml',
        frequency: OD,
        duration: '3 months',
      },
    ],
  },
  {
    key: 'C1-v3',
    patient: 'C1',
    doctor: 'ayesha',
    date: '2026-11-11',
    diagnosis: 'Routine child health examination',
    icd10: 'Z00.12',
    fields: fields({
      'complaint.chief_complaint': '5-month check. Rolling over, reaches for toys',
      'vitals.weight_kg': '7.2',
      'vitals.length_cm': '65',
      'vitals.head_circ_cm': '42.2',
      'development.gm_roll': 'yes:5',
      'development.fm_reach': 'yes:4',
      'development.ln_laugh': 'yes:4',
    }),
    advice: 'Start complementary feeds at 6 months: mashed dal-rice, fruit. Continue breastfeeding.',
  },
  // ---------------- C2: toddler
  {
    key: 'C2-v1',
    patient: 'C2',
    doctor: 'ayesha',
    date: '2025-11-05',
    diagnosis: 'Routine child health examination',
    icd10: 'Z00.12',
    fields: fields({
      'complaint.chief_complaint': '1-year check',
      'vitals.weight_kg': '9.0',
      'vitals.length_cm': '74',
      'vitals.head_circ_cm': '45',
      'development.gm_stand_support': 'yes:9',
      'development.fm_pincer': 'yes:11',
      'development.sp_byebye': 'yes:10',
      'development.ln_bisyl': 'yes:9',
    }),
  },
  {
    key: 'C2-v2',
    patient: 'C2',
    doctor: 'ayesha',
    date: '2026-05-06',
    diagnosis: 'Routine child health examination',
    icd10: 'Z00.12',
    fields: fields({
      'complaint.chief_complaint': '18-month check and booster vaccines',
      'vitals.weight_kg': '10.4',
      'vitals.length_cm': '81',
      'vitals.head_circ_cm': '46.5',
      'development.gm_walk': 'yes:13',
      'development.ln_words': 'yes:12',
      'development.sp_called': 'yes:13',
      'development.fm_scribble': 'yes:17',
    }),
  },
  {
    key: 'C2-v3',
    patient: 'C2',
    doctor: 'ayesha',
    date: '2026-11-04',
    diagnosis: 'Routine child health examination',
    icd10: 'Z00.12',
    fields: fields({
      'complaint.chief_complaint': '2-year check. Picky eater',
      'vitals.weight_kg': '11.2',
      'vitals.height_cm': '86',
      'vitals.head_circ_cm': '47.2',
      'development.gm_run': 'yes:19',
      'development.ln_vocab': 'yes:20',
      'development.sp_copies': 'yes:22',
      'development.ln_sentence': 'no',
    }),
    advice:
      'Family meals, no screen time while eating. Two-word sentences expected by 30 months: review then.',
  },
  // ---------------- C3: school-age child with asthma
  {
    key: 'C3-v1',
    patient: 'C3',
    doctor: 'ayesha',
    date: '2026-08-24',
    diagnosis: 'Mild persistent asthma, uncomplicated',
    icd10: 'J45.30',
    fields: fields({
      'complaint.chief_complaint': 'Night cough and wheeze 2–3 times a week for a month, worse with dust',
      'vitals.weight_kg': '24',
      'vitals.height_cm': '126',
      'vitals.spo2': '97',
      'exam.systemic': 'Bilateral scattered wheeze, no retractions',
    }),
    rx: [
      {
        brand: '',
        generic: 'budesonide 200 mcg',
        form: 'Inhaler with spacer',
        dose: '1 puff',
        frequency: BD,
        duration: '1 month',
      },
      {
        brand: '',
        generic: 'salbutamol 100 mcg',
        form: 'Inhaler with spacer',
        dose: '2 puffs',
        frequency: 'SOS',
        duration: '1 month',
        instructionsEn: 'When wheezy, up to 4 times a day',
      },
    ],
    advice: 'Rinse mouth after the steroid inhaler. Keep bedding dust-free.',
  },
  {
    key: 'C3-v2',
    patient: 'C3',
    doctor: 'ayesha',
    date: '2026-10-19',
    diagnosis: 'Mild persistent asthma, uncomplicated',
    icd10: 'J45.30',
    fields: fields({
      'complaint.chief_complaint': 'Wheeze once in 2 weeks. Using spacer well',
      'vitals.weight_kg': '24.6',
      'vitals.height_cm': '127.2',
      'vitals.spo2': '99',
      'exam.systemic': 'Chest clear',
    }),
    rx: [
      {
        brand: '',
        generic: 'budesonide 200 mcg',
        form: 'Inhaler with spacer',
        dose: '1 puff',
        frequency: BD,
        duration: '2 months',
      },
      {
        brand: '',
        generic: 'salbutamol 100 mcg',
        form: 'Inhaler with spacer',
        dose: '2 puffs',
        frequency: 'SOS',
        duration: '2 months',
      },
    ],
  },
  // ---------------- C4: acute illness with a weight for the dose check
  {
    key: 'C4-v1',
    patient: 'C4',
    doctor: 'ayesha',
    date: '2026-06-29',
    diagnosis: 'Acute upper respiratory infection',
    icd10: 'J06.9',
    fields: fields({
      'complaint.chief_complaint': 'Fever and cold 2 days',
      'vitals.weight_kg': '15',
      'vitals.height_cm': '100',
      'vitals.temperature_f': '100.8',
    }),
    rx: [
      {
        brand: '',
        generic: 'paracetamol 250 mg/5 ml',
        form: 'Syrup',
        dose: '7.5 ml',
        frequency: 'SOS',
        duration: '3 days',
        instructionsEn: 'For fever above 100°F, at least 6 hours apart',
      },
    ],
  },

  // ---------------- O1: right knee replacement, recovery over several visits
  {
    key: 'O1-v1',
    patient: 'O1',
    doctor: 'rohan',
    date: '2026-10-26',
    diagnosis: 'Presence of right artificial knee joint',
    icd10: 'Z96.651',
    fields: fields({
      'complaint.chief_complaint': 'Two weeks after right TKR (12 Oct). Wound healthy, walking with walker',
      'pain.score': '6',
      'pain.side': 'Right',
      'pain.site': 'Knee',
      'recovery.plan': RECOVERY_PLAN_MARKER,
      'recovery.rom': '0–60',
      'recovery.weight_bearing': 'Partial',
      'recovery.ms_tkr_walker': '2026-10-19',
      'exam.systemic': 'Right knee: wound healed, sutures removed. Mild swelling. Calf soft',
    }),
    rx: [
      {
        brand: '',
        generic: 'paracetamol 650 mg',
        form: 'Tablet',
        dose: '1',
        frequency: TDS,
        timing: 'After food',
        duration: '2 weeks',
      },
      {
        brand: '',
        generic: 'calcium + vitamin D3',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '3 months',
      },
    ],
    advice: 'Physiotherapy daily: knee bending and quadriceps exercises. Ice after exercise.',
  },
  {
    key: 'O1-v2',
    patient: 'O1',
    doctor: 'rohan',
    date: '2026-11-16',
    diagnosis: 'Presence of right artificial knee joint',
    icd10: 'Z96.651',
    fields: fields({
      'complaint.chief_complaint':
        'Five weeks after right TKR. Climbing stairs with railing, walking with stick',
      'pain.score': '4',
      'pain.side': 'Right',
      'pain.site': 'Knee',
      'recovery.plan': RECOVERY_PLAN_MARKER,
      'recovery.rom': '0–85',
      'recovery.weight_bearing': 'Partial',
      'recovery.ms_tkr_stairs': '2026-10-30',
      'recovery.ms_tkr_stick': '2026-11-12',
      'exam.systemic': 'Right knee: no effusion, quadriceps improving',
    }),
    rx: [
      {
        brand: '',
        generic: 'paracetamol 650 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'SOS',
        duration: '2 weeks',
      },
    ],
  },
  {
    key: 'O1-v3',
    patient: 'O1',
    doctor: 'rohan',
    date: '2026-12-07',
    diagnosis: 'Presence of right artificial knee joint',
    icd10: 'Z96.651',
    fields: fields({
      'complaint.chief_complaint': 'Eight weeks after right TKR. Walking without support indoors',
      'pain.score': '2',
      'pain.side': 'Right',
      'pain.site': 'Knee',
      'recovery.plan': RECOVERY_PLAN_MARKER,
      'recovery.rom': '0–100',
      'recovery.weight_bearing': 'Full',
      'recovery.ms_tkr_rom90': '2026-11-28',
      'recovery.ms_tkr_fwb': '2026-12-03',
    }),
    advice: 'Continue exercises. Avoid squatting and sitting cross-legged.',
  },
  // ---------------- O2: knee osteoarthritis
  {
    key: 'O2-v1',
    patient: 'O2',
    doctor: 'rohan',
    date: '2026-11-02',
    diagnosis: 'Unilateral primary osteoarthritis, left knee',
    icd10: 'M17.12',
    fields: fields({
      'complaint.chief_complaint': 'Left knee pain for 6 months, worse on stairs and squatting',
      'pain.score': '6',
      'pain.side': 'Left',
      'pain.site': 'Knee',
      'exam.systemic': 'Left knee: medial joint line tenderness, crepitus, no effusion. ROM 0–120',
    }),
    rx: [
      {
        brand: '',
        generic: 'diclofenac 1%',
        form: 'Gel',
        dose: 'Thin layer',
        frequency: TDS,
        duration: '3 weeks',
        applyTo: 'Left knee',
      },
      {
        brand: '',
        generic: 'calcium + vitamin D3',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '3 months',
      },
    ],
    advice: 'Quadriceps exercises twice a day. Lose 4–5 kg.',
    investigations: [{ name: 'X-ray left knee, standing AP and lateral' }],
  },
  // ---------------- O3: wrist fracture
  {
    key: 'O3-v1',
    patient: 'O3',
    doctor: 'rohan',
    date: '2026-11-20',
    diagnosis: 'Fracture of lower end of left radius, initial encounter',
    icd10: 'S52.502A',
    fields: fields({
      'complaint.chief_complaint': 'Fell on outstretched left hand while playing cricket today',
      'pain.score': '8',
      'pain.side': 'Left',
      'pain.site': 'Wrist',
      'recovery.plan': RECOVERY_PLAN_MARKER,
      'exam.systemic': 'Left wrist: swelling and dinner-fork deformity, distal pulses and sensation normal',
    }),
    rx: [
      {
        brand: '',
        generic: 'aceclofenac + paracetamol',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        timing: 'After food',
        duration: '5 days',
      },
    ],
    advice: 'Keep the hand raised. Move the fingers often. Come at once if fingers go numb or blue.',
  },
  {
    key: 'O3-v2',
    patient: 'O3',
    doctor: 'rohan',
    date: '2026-12-04',
    diagnosis: 'Fracture of lower end of left radius, subsequent encounter',
    icd10: 'S52.502A',
    fields: fields({
      'complaint.chief_complaint': 'Two weeks in cast. Pain much less',
      'pain.score': '3',
      'pain.side': 'Left',
      'pain.site': 'Wrist',
      'recovery.plan': RECOVERY_PLAN_MARKER,
      'exam.systemic': 'Cast intact, fingers move freely, no swelling',
    }),
  },
  // ---------------- O4: frozen shoulder
  {
    key: 'O4-v1',
    patient: 'O4',
    doctor: 'rohan',
    date: '2026-11-23',
    diagnosis: 'Adhesive capsulitis of right shoulder',
    icd10: 'M75.01',
    fields: fields({
      'complaint.chief_complaint': 'Right shoulder pain and stiffness 3 months, cannot comb hair',
      'pain.score': '5',
      'pain.side': 'Right',
      'pain.site': 'Shoulder',
      'exam.systemic': 'Right shoulder: painful restriction of all movements, external rotation most',
    }),
    rx: [
      {
        brand: '',
        generic: 'paracetamol 650 mg',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        duration: '2 weeks',
      },
    ],
    advice: 'Pendulum and wall-climbing exercises 3 times a day. Keep sugars controlled.',
  },

  // ---------------- P1: pain scores trending down over four visits
  {
    key: 'P1-v1',
    patient: 'P1',
    doctor: 'ashit',
    date: '2026-09-07',
    diagnosis: 'Lumbar radiculopathy',
    icd10: 'M54.16',
    fields: fields({
      'complaint.chief_complaint': 'Low back pain going down the left leg for 3 months, tingling in the foot',
      'pain.score': '8',
      'pain.side': 'Left',
      'pain.site': 'Lower back and leg',
      'pain.character': 'Shooting',
      'exam.systemic': 'Left SLR positive at 40°. Power normal. Left ankle reflex reduced',
    }),
    rx: [
      {
        brand: '',
        generic: 'pregabalin 75 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '2 weeks',
      },
      {
        brand: '',
        generic: 'etoricoxib 90 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'After food',
        duration: '5 days',
      },
    ],
    investigations: [{ name: 'MRI lumbosacral spine' }],
  },
  {
    key: 'P1-v2',
    patient: 'P1',
    doctor: 'ashit',
    date: '2026-09-28',
    diagnosis: 'Lumbar radiculopathy',
    icd10: 'M54.16',
    fields: fields({
      'complaint.chief_complaint':
        'MRI: L4-L5 disc prolapse compressing left L5 root. Pain a little better. Left L4-L5 transforaminal epidural steroid injection given today',
      'pain.score': '6',
      'pain.side': 'Left',
      'pain.site': 'Lower back and leg',
      'pain.character': 'Shooting',
    }),
    rx: [
      {
        brand: '',
        generic: 'pregabalin 75 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '4 weeks',
      },
    ],
  },
  {
    key: 'P1-v3',
    patient: 'P1',
    doctor: 'ashit',
    date: '2026-10-26',
    diagnosis: 'Lumbar radiculopathy',
    icd10: 'M54.16',
    fields: fields({
      'complaint.chief_complaint': 'Leg pain much better after the injection. Some back ache on long sitting',
      'pain.score': '4',
      'pain.side': 'Left',
      'pain.site': 'Lower back',
    }),
    rx: [
      {
        brand: '',
        generic: 'pregabalin 75 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '4 weeks',
      },
    ],
    advice: 'Core strengthening with the physiotherapist. No heavy lifting.',
  },
  {
    key: 'P1-v4',
    patient: 'P1',
    doctor: 'ashit',
    date: '2026-11-30',
    diagnosis: 'Lumbar radiculopathy',
    icd10: 'M54.16',
    fields: fields({
      'complaint.chief_complaint': 'Mostly comfortable, back ache only after housework',
      'pain.score': '3',
      'pain.side': 'Left',
      'pain.site': 'Lower back',
    }),
    advice: 'Taper pregabalin: one every other night for a week, then stop.',
  },
  // ---------------- P2: post-herpetic neuralgia
  {
    key: 'P2-v1',
    patient: 'P2',
    doctor: 'ashit',
    date: '2026-10-19',
    diagnosis: 'Postherpetic neuralgia',
    icd10: 'B02.29',
    fields: fields({
      'complaint.chief_complaint':
        'Burning pain over right chest wall since shingles 3 months ago, worse at night',
      'pain.score': '7',
      'pain.side': 'Right',
      'pain.site': 'Chest wall (T6)',
      'pain.character': 'Burning',
    }),
    rx: [
      {
        brand: '',
        generic: 'pregabalin 75 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '4 weeks',
      },
      {
        brand: '',
        generic: 'lidocaine 5%',
        form: 'Patch',
        dose: '1 patch',
        frequency: OD,
        duration: '2 weeks',
        instructionsEn: '12 hours on, 12 hours off',
        applyTo: 'Right chest wall',
      },
    ],
  },
  {
    key: 'P2-v2',
    patient: 'P2',
    doctor: 'ashit',
    date: '2026-11-23',
    diagnosis: 'Postherpetic neuralgia',
    icd10: 'B02.29',
    fields: fields({
      'complaint.chief_complaint': 'Sleeping better, burning less',
      'pain.score': '5',
      'pain.side': 'Right',
      'pain.site': 'Chest wall (T6)',
      'pain.character': 'Burning',
    }),
    rx: [
      {
        brand: '',
        generic: 'pregabalin 75 mg',
        form: 'Capsule',
        dose: '1',
        frequency: BD,
        duration: '4 weeks',
      },
    ],
  },
  // ---------------- P3: migraine
  {
    key: 'P3-v1',
    patient: 'P3',
    doctor: 'ashit',
    date: '2026-11-09',
    diagnosis: 'Migraine without aura, not intractable',
    icd10: 'G43.009',
    fields: fields({
      'complaint.chief_complaint': 'Throbbing one-sided headache 6–8 days a month with nausea, light hurts',
      'pain.score': '7',
      'pain.site': 'Head',
      'pain.character': 'Throbbing',
    }),
    rx: [
      {
        brand: '',
        generic: 'propranolol 20 mg',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        duration: '1 month',
      },
      {
        brand: '',
        generic: 'naproxen 500 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'SOS',
        duration: '1 month',
        instructionsEn: 'At the start of a headache, not more than 2 a day',
      },
    ],
    advice: 'Headache diary. Regular sleep and meals.',
  },
  // ---------------- P4: knee pain, CKD, ibuprofen allergy
  {
    key: 'P4-v1',
    patient: 'P4',
    doctor: 'ashit',
    date: '2026-11-16',
    diagnosis: 'Bilateral primary osteoarthritis of knee',
    icd10: 'M17.0',
    fields: fields({
      'complaint.chief_complaint':
        'Both knees painful for years, right worse. Told by nephrologist to avoid painkillers',
      'pain.score': '6',
      'pain.side': 'Both',
      'pain.site': 'Knees',
    }),
    rx: [
      {
        brand: '',
        generic: 'paracetamol 650 mg',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        duration: '2 weeks',
      },
    ],
    labs: {
      date: '2026-11-10',
      labName: LAB_A,
      values: [
        { code: 'CREAT', name: 'Serum creatinine', value: '1.8', unit: 'mg/dL', ref: '0.7–1.3', flag: 'H' },
      ],
    },
  },

  // ---------------- W1: first trimester
  {
    key: 'W1-v1',
    patient: 'W1',
    doctor: 'maithili',
    date: '2026-11-24',
    diagnosis: 'Supervision of normal first pregnancy, first trimester',
    icd10: 'Z34.01',
    fields: fields({
      'complaint.chief_complaint': 'Missed period, home pregnancy test positive. Mild nausea',
      'vitals.bp': '108/68',
      'vitals.weight_kg': '54',
      'exam.systemic': 'Abdomen soft',
    }),
    rx: [
      {
        brand: '',
        generic: 'folic acid 5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '3 months',
      },
    ],
    investigations: [
      { name: 'CBC', code: 'HB' },
      { name: 'TSH', code: 'TSH' },
      { name: 'Blood group and Rh' },
      { name: 'USG for dating' },
    ],
    labs: {
      date: '2026-11-26',
      labName: LAB_B,
      values: [
        { code: 'HB', name: 'Haemoglobin', value: '11.4', unit: 'g/dL', ref: '11.0–15.0' },
        { code: 'TSH', name: 'TSH', value: '2.1', unit: 'µIU/mL', ref: '0.1–2.5' },
      ],
    },
  },
  {
    key: 'W1-v2',
    patient: 'W1',
    doctor: 'maithili',
    date: '2026-12-08',
    diagnosis: 'Supervision of normal first pregnancy, first trimester',
    icd10: 'Z34.01',
    fields: fields({
      'complaint.chief_complaint':
        'Dating scan: single live intrauterine pregnancy, CRL 7 weeks 1 day, EDD 29 Jul 2027',
      'vitals.bp': '110/70',
      'vitals.weight_kg': '54',
    }),
    rx: [
      {
        brand: '',
        generic: 'folic acid 5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '2 months',
      },
      {
        brand: '',
        generic: 'doxylamine + pyridoxine',
        form: 'Tablet',
        dose: '1',
        frequency: HS,
        duration: '2 weeks',
      },
    ],
    advice: 'Small frequent meals. NT scan at 11–13 weeks.',
  },
  // ---------------- W2: third trimester, previous caesarean
  {
    key: 'W2-v1',
    patient: 'W2',
    doctor: 'maithili',
    date: '2026-06-15',
    diagnosis: 'Supervision of pregnancy with history of caesarean, first trimester',
    icd10: 'O34.211',
    fields: fields({
      'complaint.chief_complaint': '8 weeks, second pregnancy; previous LSCS 3 years ago for breech',
      'vitals.bp': '112/72',
      'vitals.weight_kg': '58',
    }),
    rx: [
      {
        brand: '',
        generic: 'folic acid 5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        duration: '2 months',
      },
    ],
  },
  {
    key: 'W2-v2',
    patient: 'W2',
    doctor: 'maithili',
    date: '2026-08-31',
    diagnosis: 'Supervision of pregnancy with history of caesarean, second trimester',
    icd10: 'O34.211',
    fields: fields({
      'complaint.chief_complaint': '19 weeks. Anomaly scan normal, placenta upper segment posterior',
      'vitals.bp': '114/72',
      'vitals.weight_kg': '61',
      'exam.systemic': 'Fundal height 19 weeks',
    }),
    rx: [
      {
        brand: '',
        generic: 'ferrous ascorbate + folic acid',
        form: 'Tablet',
        dose: '1',
        frequency: OD,
        timing: 'After lunch',
        duration: '3 months',
      },
      {
        brand: '',
        generic: 'calcium carbonate 500 mg',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        duration: '3 months',
      },
    ],
  },
  {
    key: 'W2-v3',
    patient: 'W2',
    doctor: 'maithili',
    date: '2026-10-12',
    diagnosis: 'Supervision of pregnancy with history of caesarean, second trimester',
    icd10: 'O34.211',
    fields: fields({
      'complaint.chief_complaint': '25 weeks. Good fetal movements',
      'vitals.bp': '120/78',
      'vitals.weight_kg': '64',
      'exam.systemic': 'Fundal height 25 weeks, FHR 144/min',
    }),
    investigations: [{ name: 'OGTT (75 g)' }, { name: 'CBC', code: 'HB' }],
    labs: {
      date: '2026-10-14',
      labName: LAB_B,
      values: [{ code: 'HB', name: 'Haemoglobin', value: '10.4', unit: 'g/dL', ref: '11.0–15.0', flag: 'L' }],
    },
  },
  {
    key: 'W2-v4',
    patient: 'W2',
    doctor: 'maithili',
    date: '2026-11-23',
    diagnosis: 'Gestational hypertension, third trimester',
    icd10: 'O13.3',
    fields: fields({
      'complaint.chief_complaint': '31 weeks. Mild swelling of feet',
      'vitals.bp': '138/88',
      'vitals.weight_kg': '67',
      'exam.systemic': 'Fundal height 31 weeks, cephalic, FHR 140/min. Pedal oedema +',
    }),
    advice: 'Referred to Dr. Stuti for BP. Count fetal movements daily.',
  },
  {
    key: 'W2-v5',
    patient: 'W2',
    doctor: 'maithili',
    date: '2026-12-07',
    diagnosis: 'Gestational hypertension, third trimester',
    icd10: 'O13.3',
    fields: fields({
      'complaint.chief_complaint': '33 weeks. On labetalol; BP at home 126–134/80–86',
      'vitals.bp': '130/84',
      'vitals.weight_kg': '68',
      'exam.systemic': 'Fundal height 33 weeks, cephalic, FHR 138/min',
    }),
    advice: 'Planned repeat caesarean at 38–39 weeks; growth scan at 34 weeks.',
  },
  // ---------------- W3: PCOS
  {
    key: 'W3-v1',
    patient: 'W3',
    doctor: 'maithili',
    date: '2026-10-28',
    diagnosis: 'Polycystic ovarian syndrome',
    icd10: 'E28.2',
    fields: fields({
      'complaint.chief_complaint': 'Periods every 2–3 months, acne, weight gain. Wants to conceive next year',
      'vitals.bp': '118/76',
      'vitals.weight_kg': '76',
    }),
    rx: [
      {
        brand: '',
        generic: 'metformin',
        form: 'Tablet (SR)',
        dose: '1',
        frequency: OD,
        timing: 'After dinner',
        duration: '3 months',
      },
    ],
    advice: 'Lose 5–7 kg. Track periods.',
  },
  // ---------------- W4: delivered, breastfeeding
  {
    key: 'W4-v1',
    patient: 'W4',
    doctor: 'maithili',
    date: '2026-10-20',
    diagnosis: 'Routine postpartum follow-up',
    icd10: 'Z39.2',
    fields: fields({
      'complaint.chief_complaint': 'Normal delivery 5 Oct, baby girl 2.9 kg. Breastfeeding well',
      'vitals.bp': '116/74',
      'exam.systemic': 'Uterus involuting, episiotomy healed',
    }),
    rx: [
      {
        brand: '',
        generic: 'calcium carbonate 500 mg',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        duration: '3 months',
      },
    ],
  },

  // ---------------- U1: BPH with IPSS, PSA and flow over four visits
  {
    key: 'U1-v1',
    patient: 'U1',
    doctor: 'omkar',
    date: '2026-08-10',
    diagnosis: 'Benign prostatic hyperplasia with lower urinary tract symptoms',
    icd10: 'N40.1',
    fields: fields({
      'complaint.chief_complaint': 'Poor stream, up 4 times at night, dribbling for a year',
      ...ipss([4, 4, 3, 3, 4, 2, 4], 5),
      'uro.prostate_size': '45',
      'uro.prostate_consistency': 'Firm',
      'uro.prostate_nodule': 'No',
      'uro.median_sulcus': 'Obliterated',
      'uro.qmax': '7.5',
      'uro.voided_volume': '180',
      'uro.pvr': '130',
    }),
    rx: [
      {
        brand: '',
        generic: 'tamsulosin 0.4 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '1 month',
      },
    ],
    labs: {
      date: '2026-08-08',
      labName: LAB_A,
      values: [
        { code: 'PSA', name: 'PSA (total)', value: '3.4', unit: 'ng/mL', ref: '<4.0' },
        { code: 'CREAT', name: 'Serum creatinine', value: '1.1', unit: 'mg/dL', ref: '0.7–1.3' },
      ],
    },
  },
  {
    key: 'U1-v2',
    patient: 'U1',
    doctor: 'omkar',
    date: '2026-09-21',
    diagnosis: 'Benign prostatic hyperplasia with lower urinary tract symptoms',
    icd10: 'N40.1',
    fields: fields({
      'complaint.chief_complaint': 'Stream better, still up 3 times at night',
      ...ipss([3, 3, 2, 3, 3, 1, 3], 4),
      'uro.qmax': '10',
      'uro.voided_volume': '210',
      'uro.pvr': '90',
    }),
    rx: [
      {
        brand: '',
        generic: 'tamsulosin 0.4 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '3 months',
      },
      {
        brand: '',
        generic: 'dutasteride 0.5 mg',
        form: 'Capsule',
        dose: '1',
        frequency: OD,
        duration: '3 months',
      },
    ],
    advice: 'Less fluid after 7 pm. No tea or coffee in the evening.',
  },
  {
    key: 'U1-v3',
    patient: 'U1',
    doctor: 'omkar',
    date: '2026-11-02',
    diagnosis: 'Benign prostatic hyperplasia with lower urinary tract symptoms',
    icd10: 'N40.1',
    fields: fields({
      'complaint.chief_complaint': 'Up twice at night. Happy with the stream',
      ...ipss([2, 2, 1, 2, 2, 1, 2], 3),
      'uro.qmax': '12.5',
      'uro.voided_volume': '240',
      'uro.pvr': '60',
    }),
    rx: [
      {
        brand: '',
        generic: 'tamsulosin 0.4 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '3 months',
      },
      {
        brand: '',
        generic: 'dutasteride 0.5 mg',
        form: 'Capsule',
        dose: '1',
        frequency: OD,
        duration: '3 months',
      },
    ],
    labs: {
      date: '2026-10-31',
      labName: LAB_A,
      values: [{ code: 'PSA', name: 'PSA (total)', value: '2.1', unit: 'ng/mL', ref: '<4.0' }],
    },
  },
  {
    key: 'U1-v4',
    patient: 'U1',
    doctor: 'omkar',
    date: '2026-12-07',
    diagnosis: 'Benign prostatic hyperplasia with lower urinary tract symptoms',
    icd10: 'N40.1',
    fields: fields({
      'complaint.chief_complaint': 'Doing well. Up once at night',
      ...ipss([1, 2, 1, 1, 2, 0, 1], 2),
      'uro.qmax': '14',
      'uro.voided_volume': '260',
      'uro.pvr': '40',
    }),
    advice: 'Dutasteride halves the PSA: double the PSA value when reading future reports.',
  },
  // ---------------- U2: right lower ureteric stone, pain falling
  {
    key: 'U2-v1',
    patient: 'U2',
    doctor: 'omkar',
    date: '2026-12-01',
    diagnosis: 'Calculus of ureter',
    icd10: 'N20.1',
    fields: fields({
      'complaint.chief_complaint':
        'Sudden severe right loin pain going to the groin since morning, vomited twice',
      'pain.score': '8',
      'pain.side': 'Right',
      'pain.site': 'Loin to groin',
      'pain.character': 'Colicky',
      'uro.stones': stoneText({ side: 'Right', location: 'Lower ureter', size: '6' }),
      'exam.systemic': 'Right renal angle tenderness',
    }),
    rx: [
      {
        brand: '',
        generic: 'diclofenac 75 mg',
        form: 'Injection (IM)',
        dose: '1 ml',
        frequency: 'Once',
        duration: '1 day',
        instructionsEn: 'Given in the clinic',
      },
      {
        brand: '',
        generic: 'tamsulosin 0.4 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '2 weeks',
      },
      {
        brand: '',
        generic: 'drotaverine 80 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'SOS',
        duration: '1 week',
      },
    ],
    advice: 'Drink 3 litres of water a day. Come at once with fever or pain not settling.',
    investigations: [{ name: 'USG KUB' }, { name: 'Urine routine', code: 'U_PUS' }],
  },
  {
    key: 'U2-v2',
    patient: 'U2',
    doctor: 'omkar',
    date: '2026-12-09',
    diagnosis: 'Calculus of ureter',
    icd10: 'N20.1',
    fields: fields({
      'complaint.chief_complaint': 'No pain for 4 days. Has not seen the stone pass',
      'pain.score': '1',
      'pain.side': 'Right',
      'pain.site': 'Loin',
      'uro.stones': stoneText({ side: 'Right', location: 'Lower ureter', size: '5' }),
    }),
    rx: [
      {
        brand: '',
        generic: 'tamsulosin 0.4 mg',
        form: 'Capsule',
        dose: '1',
        frequency: HS,
        duration: '2 weeks',
      },
    ],
    investigations: [{ name: 'X-ray KUB' }],
  },
  // ---------------- U3: raised PSA
  {
    key: 'U3-v1',
    patient: 'U3',
    doctor: 'omkar',
    date: '2026-11-25',
    diagnosis: 'Elevated prostate specific antigen',
    icd10: 'R97.20',
    fields: fields({
      'complaint.chief_complaint': 'PSA 6.4 on a health check. No urinary symptoms',
      ...ipss([1, 1, 0, 0, 1, 0, 1], 1),
      'uro.prostate_size': '30',
      'uro.prostate_consistency': 'Firm',
      'uro.prostate_nodule': 'No',
      'uro.median_sulcus': 'Felt',
    }),
    investigations: [{ name: 'PSA (total)', code: 'PSA' }, { name: 'MRI prostate (multiparametric)' }],
    labs: {
      date: '2026-11-20',
      labName: LAB_B,
      values: [{ code: 'PSA', name: 'PSA (total)', value: '6.4', unit: 'ng/mL', ref: '<4.0', flag: 'H' }],
    },
  },
  // ---------------- U4: recurrent UTI
  {
    key: 'U4-v1',
    patient: 'U4',
    doctor: 'omkar',
    date: '2026-09-15',
    diagnosis: 'Urinary tract infection, site not specified',
    icd10: 'N39.0',
    fields: fields({
      'complaint.chief_complaint': 'Burning and frequency 3 days, second episode this year',
      'vitals.temperature_f': '99.4',
    }),
    rx: [
      {
        brand: '',
        generic: 'cefuroxime 500 mg',
        form: 'Tablet',
        dose: '1',
        frequency: BD,
        timing: 'After food',
        duration: '5 days',
      },
    ],
    advice: 'Drink plenty of water. Pass urine after intercourse.',
    labs: {
      date: '2026-09-15',
      labName: LAB_A,
      values: [
        { code: 'U_PUS', name: 'Urine pus cells', value: '25–30', unit: '/hpf', ref: '0–5', flag: 'H' },
      ],
    },
  },

  // ---------------- D1: psoriasis, PASI and DLQI falling, photos by body site
  {
    key: 'D1-v1',
    patient: 'D1',
    doctor: 'varsha',
    date: '2026-09-14',
    diagnosis: 'Psoriasis vulgaris',
    icd10: 'L40.0',
    fields: fields({
      'complaint.chief_complaint':
        'Scaly patches on elbows, knees and back for 5 years, worse this winter. Itchy',
      'derm.lesions': lesionsValue([
        lesion({
          morphology: ['Plaque', 'Scale'],
          colour: ['Erythematous'],
          distribution: ['Symmetrical', 'Extensor'],
          site: 'arm',
          side: 'both',
          size: '6',
        }),
        lesion({
          morphology: ['Plaque', 'Scale'],
          colour: ['Erythematous'],
          distribution: ['Localised'],
          site: 'back',
          side: 'midline',
          size: '8',
        }),
        lesion({ morphology: ['Plaque'], colour: ['Erythematous'], site: 'scalp', note: 'Behind the ears' }),
      ]),
      ...pasi({ head: [2, 1, 2, 2], upper: [3, 3, 3, 3], trunk: [3, 2, 3, 3], lower: [3, 3, 2, 3] }),
      ...dlqi(3, 2, 1, 2, 2, 1, 1, 1, 1, 2),
    }),
    rx: [
      {
        brand: '',
        generic: 'methotrexate 7.5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'Once a week',
        duration: '6 weeks',
        instructionsEn: 'Every Sunday only',
      },
      {
        brand: '',
        generic: 'folic acid 5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'Once a week',
        duration: '6 weeks',
        instructionsEn: 'Every Monday',
      },
      {
        brand: '',
        generic: 'clobetasol propionate 0.05%',
        form: 'Ointment',
        dose: 'Thin layer',
        frequency: 'Once at night',
        duration: '4 weeks',
        applyTo: 'Plaques on elbows, knees and back',
      },
    ],
    advice: 'Moisturise twice a day. No alcohol on methotrexate.',
    investigations: [
      { name: 'CBC', code: 'HB' },
      { name: 'Liver function test', code: 'ALT' },
    ],
    labs: {
      date: '2026-09-12',
      labName: LAB_A,
      values: [
        { code: 'HB', name: 'Haemoglobin', value: '14.2', unit: 'g/dL', ref: '13.0–17.0' },
        { code: 'ALT', name: 'ALT (SGPT)', value: '28', unit: 'U/L', ref: '7–56' },
      ],
    },
    photos: [
      { image: 'D1-arm-v1', site: 'arm', side: 'left' },
      { image: 'D1-back-v1', site: 'back', side: 'midline' },
    ],
  },
  {
    key: 'D1-v2',
    patient: 'D1',
    doctor: 'varsha',
    date: '2026-10-26',
    diagnosis: 'Psoriasis vulgaris',
    icd10: 'L40.0',
    fields: fields({
      'complaint.chief_complaint': 'Plaques thinner, itch less. No nausea on methotrexate',
      'derm.lesions': lesionsValue([
        lesion({
          morphology: ['Plaque', 'Scale'],
          colour: ['Erythematous'],
          distribution: ['Symmetrical', 'Extensor'],
          site: 'arm',
          side: 'both',
          size: '4',
        }),
        lesion({
          morphology: ['Plaque'],
          colour: ['Erythematous'],
          distribution: ['Localised'],
          site: 'back',
          side: 'midline',
          size: '5',
        }),
      ]),
      ...pasi({ head: [1, 1, 1, 1], upper: [2, 2, 2, 2], trunk: [2, 1, 2, 2], lower: [2, 2, 2, 2] }),
      ...dlqi(2, 1, 1, 1, 1, 0, 1, 1, 0, 1),
    }),
    rx: [
      {
        brand: '',
        generic: 'methotrexate 7.5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'Once a week',
        duration: '6 weeks',
        instructionsEn: 'Every Sunday only',
      },
      {
        brand: '',
        generic: 'folic acid 5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'Once a week',
        duration: '6 weeks',
        instructionsEn: 'Every Monday',
      },
    ],
    labs: {
      date: '2026-10-24',
      labName: LAB_A,
      values: [
        { code: 'HB', name: 'Haemoglobin', value: '13.9', unit: 'g/dL', ref: '13.0–17.0' },
        { code: 'ALT', name: 'ALT (SGPT)', value: '34', unit: 'U/L', ref: '7–56' },
      ],
    },
  },
  {
    key: 'D1-v3',
    patient: 'D1',
    doctor: 'varsha',
    date: '2026-12-07',
    diagnosis: 'Psoriasis vulgaris',
    icd10: 'L40.0',
    fields: fields({
      'complaint.chief_complaint': 'Much better. A few small patches left on elbows and lower back',
      'derm.lesions': lesionsValue([
        lesion({
          morphology: ['Plaque'],
          colour: ['Erythematous'],
          distribution: ['Extensor'],
          site: 'arm',
          side: 'left',
          size: '2',
        }),
        lesion({
          morphology: ['Patch'],
          colour: ['Hyperpigmented'],
          site: 'back',
          side: 'midline',
          note: 'Post-inflammatory, no scale',
        }),
      ]),
      ...pasi({ upper: [1, 1, 1, 1], trunk: [1, 1, 1, 1], lower: [1, 1, 1, 1] }),
      ...dlqi(1, 1, 0, 0, 0, 0, 1, 0, 0, 1),
    }),
    rx: [
      {
        brand: '',
        generic: 'methotrexate 7.5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'Once a week',
        duration: '6 weeks',
        instructionsEn: 'Every Sunday only',
      },
      {
        brand: '',
        generic: 'folic acid 5 mg',
        form: 'Tablet',
        dose: '1',
        frequency: 'Once a week',
        duration: '6 weeks',
        instructionsEn: 'Every Monday',
      },
    ],
    photos: [
      { image: 'D1-arm-v3', site: 'arm', side: 'left' },
      { image: 'D1-back-v3', site: 'back', side: 'midline' },
    ],
  },
  // ---------------- D2: acne on isotretinoin; pregnancy recorded by Gynaecology
  {
    key: 'D2-v1',
    patient: 'D2',
    doctor: 'varsha',
    date: '2026-10-05',
    diagnosis: 'Acne vulgaris',
    icd10: 'L70.0',
    fields: fields({
      'complaint.chief_complaint':
        'Painful acne on face and back for 2 years, scarring. Antibiotics did not help',
      'derm.lesions': lesionsValue([
        lesion({
          morphology: ['Papule', 'Pustule', 'Nodule'],
          colour: ['Erythematous'],
          site: 'face',
          side: 'both',
        }),
      ]),
    }),
    rx: [
      {
        brand: '',
        generic: 'isotretinoin 20 mg',
        form: 'Capsule',
        dose: '1',
        frequency: OD,
        timing: 'After food',
        duration: '1 month',
      },
    ],
    advice:
      'Must not get pregnant on isotretinoin and for 1 month after: reliable contraception. Lip balm, sunscreen.',
    investigations: [
      { name: 'Urine pregnancy test' },
      { name: 'Lipid profile', code: 'TG' },
      { name: 'Liver function test', code: 'ALT' },
    ],
  },
  {
    key: 'D2-v2',
    patient: 'D2',
    doctor: 'varsha',
    date: '2026-11-09',
    diagnosis: 'Acne vulgaris',
    icd10: 'L70.0',
    fields: fields({
      'complaint.chief_complaint': 'Fewer new spots. Dry lips',
      'derm.lesions': lesionsValue([
        lesion({ morphology: ['Papule'], colour: ['Erythematous'], site: 'face', side: 'both', note: 'Few' }),
      ]),
    }),
    rx: [
      {
        brand: '',
        generic: 'isotretinoin 20 mg',
        form: 'Capsule',
        dose: '1',
        frequency: OD,
        timing: 'After food',
        duration: '1 month',
      },
    ],
  },
  {
    key: 'D2-gyn1',
    patient: 'D2',
    doctor: 'maithili',
    date: '2026-12-10',
    diagnosis: 'Pregnancy, early, with exposure to isotretinoin',
    icd10: 'O35.5XX0',
    fields: fields({
      'complaint.chief_complaint':
        'Missed period, pregnancy test positive. On isotretinoin from the skin doctor',
      'vitals.bp': '110/70',
    }),
    advice: 'Stop isotretinoin now and tell the skin doctor. Counselled about the risk. Early scan.',
    investigations: [{ name: 'USG for dating' }],
  },
  // ---------------- D3: tinea
  {
    key: 'D3-v1',
    patient: 'D3',
    doctor: 'varsha',
    date: '2026-11-17',
    diagnosis: 'Tinea corporis',
    icd10: 'B35.4',
    fields: fields({
      'complaint.chief_complaint':
        'Itchy ring-like rash on waist and groin 2 months; used a steroid cream from the chemist',
      'derm.lesions': lesionsValue([
        lesion({
          morphology: ['Plaque', 'Scale'],
          colour: ['Erythematous'],
          distribution: ['Flexural'],
          site: 'abdomen',
          side: 'both',
          size: '10',
          note: 'Annular, active edge',
        }),
      ]),
    }),
    rx: [
      {
        brand: '',
        generic: 'itraconazole 200 mg',
        form: 'Capsule',
        dose: '1',
        frequency: OD,
        timing: 'After food',
        duration: '2 weeks',
      },
      {
        brand: '',
        generic: 'luliconazole 1%',
        form: 'Cream',
        dose: 'Thin layer',
        frequency: BD,
        duration: '4 weeks',
        applyTo: 'Rash and 2 cm around it',
      },
    ],
    advice: 'Stop the steroid cream. Wear loose cotton clothes; dry well after bathing.',
  },
  // ---------------- D4: vitiligo
  {
    key: 'D4-v1',
    patient: 'D4',
    doctor: 'varsha',
    date: '2026-10-12',
    diagnosis: 'Vitiligo',
    icd10: 'L80',
    fields: fields({
      'complaint.chief_complaint': 'White patches on backs of hands for 1 year, slowly spreading',
      'derm.lesions': lesionsValue([
        lesion({
          morphology: ['Macule'],
          colour: ['Hypopigmented'],
          distribution: ['Symmetrical'],
          site: 'hand',
          side: 'both',
          note: 'Depigmented, sharp borders',
        }),
      ]),
    }),
    rx: [
      {
        brand: '',
        generic: 'tacrolimus 0.1%',
        form: 'Ointment',
        dose: 'Thin layer',
        frequency: BD,
        duration: '2 months',
        applyTo: 'White patches on hands',
      },
    ],
    investigations: [{ name: 'TSH', code: 'TSH' }],
  },
];
