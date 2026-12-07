import type { OcrLine, Specialty } from '@swasthyaiq/shared';
import type { StructureFixture } from '../dictation/structure-fixtures';

/**
 * DIG-64: six scanned consult notes (synthetic, no real patients), gastro and eye, written as an
 * OCR engine returns a handwritten page: clinic shorthand (c/o, k/c/o, O/E, P/A, Rx, Adv, R/V),
 * brand or short drug names, OCR slips (0 for o) and lines read with low confidence. Each lists
 * what the structured note must contain (same checks as the scripted dictations, DIG-59).
 *
 * `pnpm --filter api structure-benchmark --scans` runs them against Bedrock and saves the answers
 * in scan-answers.json; scan-fixtures.spec.ts checks those answers through the mapping and the
 * medicine-catalogue matching on every test run.
 */

export interface ScanFixture {
  id: string;
  specialty: Specialty;
  lines: OcrLine[];
  expect: StructureFixture['expect'];
}

/** Lines of one page; a number after the text is the OCR confidence (default 0.93). */
const page = (n: number, rows: (string | [string, number])[]): OcrLine[] =>
  rows.map((r) =>
    typeof r === 'string'
      ? { page: n, text: r, confidence: 0.93 }
      : { page: n, text: r[0], confidence: r[1] },
  );

export const SCAN_FIXTURES: ScanFixture[] = [
  {
    id: 'scan-gastro-gerd',
    specialty: 'gastro',
    lines: page(1, [
      ['ARIHANT CLINIC  Surat', 0.99],
      'Name: Test Patient One  45/M',
      'c/o burning epigastric pain x 3 mths',
      'worse after meals & at night',
      'No vomiting. No malena.',
      'k/c/o DM on Metformin x 5 yrs',
      'O/E  BP 130/80  P 82/min',
      'P/A soft, epigastric tenderness +, no mass',
      'Imp: GERD ? PUD',
      'Rx',
      '1) Tab Pan 40  1-0-0  BBF x 4 wk',
      '2) Tab Itopride 50mg 1-0-1 x 2 wk',
      'Inv: LFT, USG abdomen',
      'Adv: avoid spicy food, late dinners',
      'R/V after 2 wks',
    ]),
    expect: {
      fields: {
        'complaint.chief_complaint': [/epigastric/, /3 month/, /no vomiting/],
        'history.past_medical': [/diabet|DM/],
        'vitals.bp': [/^130\/80$/],
        'vitals.pulse': [/^82$/],
        'gastro.per_abdomen': [/tender/],
        'plan.advice': [/spicy/],
      },
      medicines: ['pantoprazole', 'itopride'],
      // "Pan 40" is a brand: the generic had to be inferred, so the line is amber.
      flaggedMedicines: ['pantoprazole'],
      investigations: ['LFT', 'USG abdomen'],
      diagnoses: [/reflux|GERD/i],
      followUpDays: 14,
      nowhere: [/Test Patient/i, /Arihant/i],
    },
  },
  {
    id: 'scan-gastro-gallstones',
    specialty: 'gastro',
    lines: page(1, [
      'c/o RUQ pain on & off x 6 months',
      ['ass. with fatty fod intolerence', 0.62],
      ['H/o jaundice 1 yr back', 0.81],
      'O/E icterus -  BP 124/76',
      ['P/A tenderness RHC, Murphys +ve', 0.77],
      'USG: multiple GB calculi, CBD 5 mm',
      'Imp: Symptomatic cholelithiasis',
      'Plan: Lap. cholecystectomy',
      ['Tab Paracetam0l 650 SOS', 0.71],
      'Inv: CBC, LFT, PT-INR',
      'Adv: low fat diet',
    ]),
    expect: {
      fields: {
        'complaint.chief_complaint': [/RUQ|right upper/, /6 month/],
        'vitals.bp': [/^124\/76$/],
        'gastro.per_abdomen': [/murphy/],
        'plan.plan': [/laparoscopic cholecystectomy|lap\.? cholecystectomy/],
        'plan.advice': [/low fat/],
      },
      medicines: ['paracetamol'],
      // Read as "Paracetam0l" on an unclear line.
      flaggedMedicines: ['paracetamol'],
      investigations: ['CBC', 'LFT'],
      diagnoses: [/cholelith|gall ?stone/i],
    },
  },
  {
    id: 'scan-gastro-two-pages',
    specialty: 'gastro',
    lines: [
      ...page(1, [
        'F/U case of acute pancreatitis',
        'Pain abdomen reduced, tolerating orally',
        'Wt 68 kg   Temp 98.6 F',
        'P/A soft, mild epigastric tenderness',
      ]),
      ...page(2, [
        'Rx',
        'Tab Pantoprazole 40mg 1-0-0 x 2 wk',
        'Tab Ondansetron 4 mg SOS',
        'Inv: S. amylase, S. lipase',
        'Adv: no alcohol, low fat diet',
        'Review after 1 week',
      ]),
    ],
    expect: {
      fields: {
        'vitals.weight_kg': [/^68$/],
        'vitals.temperature_f': [/^98\.6$/],
        'gastro.per_abdomen': [/epigastric/],
        'plan.advice': [/alcohol/],
      },
      medicines: ['pantoprazole', 'ondansetron'],
      investigations: ['Serum amylase'],
      diagnoses: [/pancreatitis/i],
      followUpDays: 7,
    },
  },
  {
    id: 'scan-eye-cataract',
    specialty: 'eye',
    lines: page(1, [
      'Pre-op evaluation',
      'c/o gradual painless dim. of vision RE x 1 yr',
      'VA  RE 6/36   LE 6/9',
      'IOP (AT)  RE 16  LE 15',
      'Lens  RE NS3   LE NS1',
      'Cornea clear OU',
      'Fundus WNL OU, CDR 0.3',
      'Plan: Phaco + PCIOL RE,  IOL 21.5 D',
      'Rx: Moxi E/D QID RE x 1 wk, start 2 days pre-op',
    ]),
    expect: {
      fields: {
        'complaint.chief_complaint': [/OD|right eye|RE/, /1 year/, /painless/],
        'eye.re_va_unaided': [/6\/36/],
        'eye.le_va_unaided': [/6\/9/],
        'eye.re_iop': [/^16$/],
        'eye.le_iop': [/^15$/],
        'eye.re_lens': [/NS ?3|nuclear sclerosis grade 3/i],
        'eye.le_lens': [/NS ?1|nuclear sclerosis grade 1/i],
        'eye.re_cornea': [/clear/],
        'eye.le_cornea': [/clear/],
        'eye.surgery_iol': [/21\.5/],
        'plan.plan': [/phaco/],
      },
      medicines: ['moxifloxacin'],
      // "Moxi" is shorthand: the generic had to be inferred.
      flaggedMedicines: ['moxifloxacin'],
      diagnoses: [/cataract/i],
    },
  },
  {
    id: 'scan-eye-allergy',
    specialty: 'eye',
    lines: page(1, [
      'Itching, redness OU x 1 wk, watering +',
      'VA 6/6 OU',
      ['Conj: congested, papillae + OU', 0.74],
      'Cornea clear OU',
      'Imp: Allergic conjunctivitis',
      'Olopatadine 0.1% E/D BD OU x 2 wk',
      ['CMC E/D QID OU', 0.7],
      "Adv: don't rub eyes",
      'R/V 2 wks',
    ]),
    expect: {
      fields: {
        'eye.re_va_unaided': [/6\/6/],
        'eye.le_va_unaided': [/6\/6/],
        'eye.re_conjunctiva': [/congest/],
        'eye.le_conjunctiva': [/congest/],
        'plan.advice': [/rub/],
      },
      medicines: ['olopatadine', 'carboxymethylcellulose'],
      // "CMC" is shorthand, on an unclear line.
      flaggedMedicines: ['carboxymethylcellulose'],
      diagnoses: [/allergic conjunctivitis/i],
      followUpDays: 14,
    },
  },
  {
    id: 'scan-eye-one-eye',
    specialty: 'eye',
    lines: page(1, [
      'LE redness, pain since yesterday after dust particle',
      'LE VA 6/9',
      'LE cornea: small epithelial defect, fluorescein +, no infiltrate',
      'Conj congested LE',
      'Rx  Moxifloxacin 0.5% E/D QID LE x 5 days',
      'R/V 3 days',
    ]),
    expect: {
      fields: {
        'eye.le_va_unaided': [/6\/9/],
        'eye.le_cornea': [/epithelial defect/],
        'eye.le_conjunctiva': [/congest/],
      },
      absent: ['eye.re_va_unaided', 'eye.re_cornea', 'eye.re_conjunctiva'],
      medicines: ['moxifloxacin'],
      followUpDays: 3,
    },
  },
];
