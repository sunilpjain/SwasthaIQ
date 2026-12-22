import {
  ALARM_FEATURES,
  COVER_TEST_OPTIONS,
  DILATATION,
  EXAM_ROWS,
  EYE_FIELD,
  FIELD,
  GROWTH_FIELD,
  IPSS_FIELD,
  MEDIAN_SULCUS,
  PROSTATE_CONSISTENCY,
  PROSTATE_NODULE,
  STONE_LOCATIONS,
  STONE_SIDES,
  URO_FIELD,
  BODY_SITE_LABEL,
  DISTRIBUTIONS,
  LESION_COLOURS,
  LESIONS_FIELD,
  MORPHOLOGY,
  PHOTO_SIDE_LABEL,
  GASTRO_FIELD,
  INVESTIGATION_CHIPS,
  IOP_METHODS,
  LAB_TESTS,
  NO_ALARM_FEATURES,
  PAIN_CHARACTERS,
  PAIN_FIELD,
  PAIN_SIDES,
  PAIN_WORSE_WITH,
  PLAN_TYPES,
  PURPOSES,
  SPECIALTIES,
  SPECIALTY,
  VISION_ROWS,
  eyeKey,
  type ConsultLayout,
  type Specialty,
} from '@swasthyaiq/shared';

/**
 * DIG-59: what the LLM is asked to fill from a dictation, per specialty. Keys are the consult
 * field keys ("section.key") the app already uses, so an accepted proposal lands in the right box.
 * The model never sees patient identity: only the transcript and this list.
 */

export interface FieldSpec {
  key: string;
  /** What belongs in the field, for the prompt. */
  hint: string;
  /** Allowed values for single-choice fields. */
  options?: readonly string[];
}

const COMMON_HISTORY: FieldSpec[] = [
  {
    key: FIELD.complaint,
    hint: 'Presenting complaints with duration and the history of the present illness, as clinical note text',
  },
  { key: FIELD.pastMedical, hint: 'Past medical history: known conditions such as diabetes, hypertension' },
  { key: FIELD.procedures, hint: 'Past surgeries and procedures, with year when said' },
  { key: FIELD.allergies, hint: 'Drug or other allergies; "No known drug allergies" only if said' },
  { key: FIELD.familySocial, hint: 'Family history, smoking, alcohol, occupation' },
];

const VITALS: FieldSpec[] = [
  { key: FIELD.bp, hint: 'Blood pressure as systolic/diastolic digits only, e.g. 130/80' },
  { key: FIELD.pulse, hint: 'Pulse per minute, digits only' },
  { key: FIELD.temperature, hint: 'Temperature in °F, digits only (convert from °C if said in °C)' },
  { key: FIELD.weight, hint: 'Weight in kg, digits only' },
  { key: FIELD.spo2, hint: 'SpO2 percent, digits only' },
  { key: FIELD.rbs, hint: 'Random blood sugar in mg/dL, digits only' },
];

const COMMON_PLAN: FieldSpec[] = [
  {
    key: FIELD.assessment,
    hint: 'The doctor’s clinical impression in words (the coded diagnoses go in diagnoses)',
  },
  {
    key: FIELD.plan,
    hint: 'Management plan: surgery planned (procedure, approach, timing), procedures, referrals, admission',
  },
  { key: FIELD.advice, hint: 'Advice to the patient: diet, activity, precautions, when to return early' },
];

/** DIG-135: the systemic examination boxes; P/A wording can differ by specialty (SYSTEMIC_PA_HINT). */
const SYSTEMIC: FieldSpec[] = [
  { key: FIELD.cvs, hint: 'CVS: heart sounds, murmurs, peripheral pulses; "NAD" if said normal' },
  {
    key: FIELD.rs,
    hint: 'RS: air entry, breath sounds, crepitations, wheeze, chest indrawing; "NAD" if said normal',
  },
  {
    key: FIELD.cns,
    hint: 'CNS: consciousness, orientation, focal deficit, power, tone, reflexes, sensation; "NAD" if said normal',
  },
  {
    key: FIELD.pa,
    hint: 'P/A (per abdomen): tenderness, guarding, liver, spleen, mass, bladder; "soft, non-tender" as said',
  },
  { key: FIELD.systemicOther, hint: 'Other systemic findings that fit none of CVS, RS, CNS or P/A' },
];

/** DIG-135: gastro and eye have the same boxes; gastro's P/A stays in gastro.per_abdomen. */
const LOCAL: FieldSpec = {
  key: FIELD.localExam,
  hint: 'Local examination of the affected part, with the side (a joint, swelling, ulcer or lesion); not CVS, RS, CNS or abdomen',
};

const GASTRO: FieldSpec[] = [
  ...COMMON_HISTORY,
  ...VITALS,
  {
    key: FIELD.generalExam,
    hint: 'General examination: pallor, icterus, oedema, lymph nodes; "NAD" if said normal',
  },
  LOCAL,
  ...SYSTEMIC.map((x) =>
    x.key === FIELD.pa
      ? {
          key: GASTRO_FIELD.perAbdomen,
          hint: 'Per abdomen (P/A) findings: tenderness and site, guarding, mass, organomegaly',
        }
      : x,
  ),
  {
    key: GASTRO_FIELD.alarmFeatures,
    hint: `Comma-separated, only from: ${ALARM_FEATURES.join(', ')}; or "${NO_ALARM_FEATURES}" when the doctor says there are none`,
  },
  { key: GASTRO_FIELD.planType, hint: 'Kind of plan', options: PLAN_TYPES },
  ...COMMON_PLAN,
];

const perEye = (key: string, label: string, extra = ''): FieldSpec[] => [
  { key: eyeKey('OD', key), hint: `${label}, right eye (OD)${extra}` },
  { key: eyeKey('OS', key), hint: `${label}, left eye (OS)${extra}` },
];

const EYE: FieldSpec[] = [
  { key: EYE_FIELD.purpose, hint: 'Purpose of the visit', options: PURPOSES },
  ...COMMON_HISTORY,
  ...VITALS,
  ...VISION_ROWS.flatMap((r) =>
    perEye(
      r.key,
      r.label === 'Unaided' ? 'Visual acuity unaided' : r.label,
      r.placeholder ? `, e.g. ${r.placeholder}` : '',
    ),
  ),
  ...perEye('iop', 'Intraocular pressure in mmHg', ', digits only'),
  { key: EYE_FIELD.iopMethod, hint: 'How IOP was measured', options: IOP_METHODS },
  ...EXAM_ROWS.flatMap((r) =>
    perEye(r.key, r.label, r.options ? `, usual terms: ${r.options.join(', ')}` : ''),
  ),
  { key: EYE_FIELD.coverTest, hint: `Cover test, usual terms: ${COVER_TEST_OPTIONS.join(', ')}` },
  { key: EYE_FIELD.examNotes, hint: 'Other examination findings that fit no row above' },
  { key: EYE_FIELD.dilatation, hint: 'Which eyes to dilate', options: DILATATION },
  LOCAL,
  ...SYSTEMIC,
  { key: EYE_FIELD.surgeryEye, hint: 'Eye to operate on', options: ['OD', 'OS', 'OU'] },
  { key: EYE_FIELD.surgeryIol, hint: 'IOL planned for surgery (type and power when said)' },
  ...COMMON_PLAN,
];

/**
 * DIG-115: the general layout. DIG-135: a local examination box, then the five systemic boxes
 * (before that, one box held both).
 */
const GENERAL: FieldSpec[] = [
  ...COMMON_HISTORY,
  ...VITALS,
  {
    key: FIELD.generalExam,
    hint: 'General examination: pallor, icterus, oedema, lymph nodes; "NAD" if said normal',
  },
  LOCAL,
  ...SYSTEMIC,
  ...COMMON_PLAN,
];

const SPECS: Record<ConsultLayout, FieldSpec[]> = { gastro: GASTRO, eye: EYE, general: GENERAL };

/** DIG-119: paediatrics, right after the weight. */
const GROWTH: FieldSpec[] = [
  { key: GROWTH_FIELD.length, hint: 'Length lying down in cm, digits only (children under 2)' },
  { key: GROWTH_FIELD.height, hint: 'Height standing in cm, digits only (children 2 and over)' },
  { key: GROWTH_FIELD.head, hint: 'Head circumference in cm, digits only' },
];

/** DIG-123: for the specialties with a pain score; asked for right after the vitals. */
const PAIN: FieldSpec[] = [
  {
    key: PAIN_FIELD.score,
    hint: 'Pain score on the 0–10 scale, one whole number only ("about six out of ten" is 6); only when a score is said',
  },
  { key: PAIN_FIELD.side, hint: 'Side of the pain', options: PAIN_SIDES },
  { key: PAIN_FIELD.site, hint: 'Where the pain is, body areas comma-separated, e.g. Knee, Lower back' },
  {
    key: PAIN_FIELD.character,
    hint: `Kind of pain, comma-separated, usual terms: ${PAIN_CHARACTERS.join(', ')}`,
  },
  {
    key: PAIN_FIELD.worseWith,
    hint: `What makes it worse, comma-separated, usual terms: ${PAIN_WORSE_WITH.join(', ')}`,
  },
];

/**
 * DIG-129, DIG-135: the local examination box in words the specialty uses. Null keeps the general
 * hint. DIG-127: DRAFT wording for each new doctor to confirm.
 */
const LOCAL_HINT: Record<Specialty, string | null> = {
  gastro:
    'Local examination, with the side: hernia (site, reducible, cough impulse), groin or scrotal swelling, perianal and per rectal (DRE, proctoscopy) findings, a wound or ulcer; other abdominal findings go in per abdomen',
  eye: 'Only a finding outside the eyes (e.g. face, sinuses, preauricular nodes), with the side; every eye or eyelid finding goes in the eye fields',
  general_medicine: null,
  paediatrics:
    'Local examination of the child: ENT (ears, throat), skin rash, fontanelle in infants, a swelling or joint with the side; not CVS, RS, CNS or abdomen',
  orthopaedics:
    'Local examination of the limb or spine, with the side: swelling, deformity, tenderness, range of movement, special tests (e.g. McMurray, Lachman, SLR), distal pulses and sensation',
  pain: 'Pain examination, with the side: site of maximum tenderness, trigger points, range of movement, SLR, neurological signs of the affected limb (power, reflexes, sensation), allodynia',
  gynaecology:
    'Gynaecological examination: per speculum and per vaginum findings, breast only if said; abdominal and obstetric findings go in P/A',
  urology:
    'Urological examination: external genitalia, scrotum and testes, DRE (prostate size, consistency, nodules, median sulcus)',
  dermatology:
    'Skin examination: each lesion’s type (macule, papule, plaque, vesicle, pustule, nodule, wheal), colour, scale, size, shape, distribution and body sites; hair, nails and mucosa',
};

/** DIG-135: the P/A box in words the specialty uses. Null keeps the general hint. */
const SYSTEMIC_PA_HINT: Record<Specialty, string | null> = {
  gastro: null,
  eye: null,
  general_medicine: null,
  paediatrics: null,
  orthopaedics: null,
  pain: null,
  gynaecology:
    'P/A (per abdomen): fundal height in weeks, lie, presentation, fetal heart rate; tenderness, mass, scar',
  urology: 'P/A (per abdomen) and loins: renal angle tenderness, palpable kidney or bladder, tenderness',
  dermatology: null,
};

/** DIG-130: urology; the doctor confirms. The seven answers are tapped in the consult, not dictated. */
const IPSS: FieldSpec[] = [
  {
    key: IPSS_FIELD.total,
    hint: 'IPSS (prostate symptom score) total 0–35, one whole number, only when the doctor says the score ("IPSS 14")',
  },
  { key: IPSS_FIELD.qol, hint: 'IPSS quality of life score 0–6, one whole number, only when said' },
];

/** DIG-131: urology findings, after the systemic examination. PSA comes from lab reports, not dictation. */
const URO: FieldSpec[] = [
  { key: URO_FIELD.prostateSize, hint: 'Prostate size on DRE or USG in grams, digits only' },
  { key: URO_FIELD.consistency, hint: 'Prostate consistency on DRE', options: PROSTATE_CONSISTENCY },
  { key: URO_FIELD.nodule, hint: 'Prostate nodule felt on DRE', options: PROSTATE_NODULE },
  { key: URO_FIELD.medianSulcus, hint: 'Median sulcus on DRE', options: MEDIAN_SULCUS },
  { key: URO_FIELD.qmax, hint: 'Uroflowmetry Qmax in ml/s, digits only' },
  { key: URO_FIELD.voided, hint: 'Uroflowmetry voided volume in ml, digits only' },
  { key: URO_FIELD.pvr, hint: 'Post-void residual urine in ml, digits only' },
  {
    key: URO_FIELD.stones,
    hint: `Stones on imaging, one line per stone: "Side · Location · size mm". Side one of ${STONE_SIDES.join(', ')}; location one of ${STONE_LOCATIONS.join(', ')}`,
  },
];

/** DIG-133: lesion descriptions, after the systemic examination. Unknown words go last as the note. */
const LESIONS: FieldSpec[] = [
  {
    key: LESIONS_FIELD,
    hint:
      'Skin lesions, one line per lesion: "Morphology · Colour · Distribution · Site · Side · size cm · note", ' +
      'leaving out parts not said; several words in one part joined by ", ". ' +
      `Morphology from ${MORPHOLOGY.join(', ')}; colour from ${LESION_COLOURS.join(', ')}; ` +
      `distribution from ${DISTRIBUTIONS.join(', ')}; site one of ${Object.values(BODY_SITE_LABEL).join(', ')}; ` +
      `side one of ${Object.values(PHOTO_SIDE_LABEL).join(', ')}`,
  },
];

export function fieldSpecs(specialty: Specialty): FieldSpec[] {
  const local = LOCAL_HINT[specialty];
  const pa = SYSTEMIC_PA_HINT[specialty];
  let specs = SPECS[SPECIALTY[specialty].layout].map((s) =>
    local && s.key === FIELD.localExam
      ? { ...s, hint: local }
      : pa && s.key === FIELD.pa
        ? { ...s, hint: pa }
        : s,
  );
  if (SPECIALTY[specialty].growth) {
    const afterWeight = specs.findIndex((s) => s.key === FIELD.weight) + 1;
    specs = [...specs.slice(0, afterWeight), ...GROWTH, ...specs.slice(afterWeight)];
  }
  if (SPECIALTY[specialty].urologyFindings) {
    const afterExam = specs.findIndex((s) => s.key === FIELD.systemicOther) + 1;
    specs = [...specs.slice(0, afterExam), ...URO, ...specs.slice(afterExam)];
  }
  if (SPECIALTY[specialty].lesions) {
    const afterExam = specs.findIndex((s) => s.key === FIELD.systemicOther) + 1;
    specs = [...specs.slice(0, afterExam), ...LESIONS, ...specs.slice(afterExam)];
  }
  if (SPECIALTY[specialty].ipss) {
    const afterVitals = specs.findIndex((s) => s.key === FIELD.rbs) + 1;
    specs = [...specs.slice(0, afterVitals), ...IPSS, ...specs.slice(afterVitals)];
  }
  if (!SPECIALTY[specialty].painScore) return specs;
  const afterVitals = specs.findIndex((s) => s.key === FIELD.rbs) + 1;
  return [...specs.slice(0, afterVitals), ...PAIN, ...specs.slice(afterVitals)];
}

/** The clinic's test names: the specialty's chips, then the other specialties', then the lab test list. */
function clinicTests(specialty: Specialty): string {
  const names = [
    ...INVESTIGATION_CHIPS[specialty],
    ...SPECIALTIES.filter((s) => s !== specialty).flatMap((s) => INVESTIGATION_CHIPS[s]),
  ].map((t) => t.testName);
  return [...new Set([...names, ...LAB_TESTS.map((t) => t.name)])].join(', ');
}

/** DIG-64: where the text comes from: the doctor's dictation, or a scanned page read by OCR. */
export type NoteSource = 'dictation' | 'scan';

const INTRO: Record<NoteSource, string[]> = {
  dictation: [
    'from the doctor’s dictation. The transcript is from speech recognition and may mix English with Hindi,',
    'Marathi or Gujarati, in any script. Medical words may be misheard.',
  ],
  scan: [
    'from a scanned page of the doctor’s consult note (usually handwritten), read by OCR. The text is in',
    'reading order and may have OCR errors: misread letters, broken words, lines out of place. Lines',
    'starting with [unclear] were hard to read. Handwritten shorthand is common: c/o complains of, h/o',
    'history of, k/c/o known case of, O/E on examination, P/A per abdomen, Rx prescription, Adv advice,',
    'Inv investigations, F/U or R/V follow-up or review, x 5d for 5 days, 1-0-1 morning-noon-night doses.',
    'In the rules below, "said" means written on the page.',
  ],
};

const SCAN_RULES = [
  '- Scanned pages: anything taken from an [unclear] line, a drug or test name that had to be guessed',
  '  from misread letters, or a number that may be misread, gets confidence below 0.85. Ignore printed',
  '  letterhead, clinic address, page numbers and the patient’s name, age and phone.',
];

export function structureSystem(specialty: Specialty, source: NoteSource = 'dictation'): string {
  const fields = fieldSpecs(specialty)
    .map((f) => `- ${f.key}: ${f.hint}${f.options ? ` (one of: ${f.options.join(' | ')})` : ''}`)
    .join('\n');
  return [
    `You write the consult note for an Indian ${SPECIALTY[specialty].promptName} clinic`,
    ...INTRO[source],
    '',
    'Rules:',
    ...(source === 'scan' ? SCAN_RULES : []),
    '- Write every value in English, as concise clinical note text, not word for word: rewrite spoken sentences',
    '  into clinical phrasing, drop restarts, fillers and repeated words, but never add or drop a fact.',
    '  Example: "loss of weight, significant loss of weight around 8 kgs in the last 2-3 months" becomes',
    '  "Significant weight loss of 8 kg in the last 2–3 months".',
    '- Keep negations ("no vomiting", "no jaundice"). Keep every number with its unit.',
    '- Eye findings: put each finding under the eye the doctor named. "Both eyes" means OD and OS. Never move a',
    '  finding to the other eye. If the eye is not clear, put it in eye.exam_notes and lower the confidence.',
    '- Only fill what the doctor said. Leave out fields with nothing said; do not write "not mentioned".',
    '- Use each field key at most once; put everything for that field in one value.',
    '- Choice fields (those with "one of") and alarm features only when the doctor says them or plainly states',
    '  the matching fact; never infer a visit purpose, plan type or "None" from silence.',
    '- medicines: every drug the doctor prescribes now (not past or stopped drugs, which belong in history).',
    '  heard is the drug name as it appears in the transcript. generic is the generic name in lowercase',
    '  English (brands become their generic). strength is the drug strength ("40 mg", "0.5%"); dose is how many',
    '  tablets, capsules or drops per time ("1", "2 drops"), never the strength. Give strength, form, dose,',
    '  frequency, timing and duration only as said, else null. frequency uses the 1-0-0-1 morning-noon-evening-night form when said as OD/BD/TDS/QID,',
    '  "twice a day", "at night" etc.; "SOS" for as needed. eye is OD, OS or OU for eye drops when said.',
    '  For creams, ointments, gels, lotions and shampoos, dose is the amount ("thin layer") and apply_to is',
    '  where on the body ("both elbows", "scalp") when said, else null; apply_to is null for other medicines.',
    '- investigations: tests the doctor orders now. heard is as in the transcript. name is the clinic’s own name',
    `  when the test is one of: ${clinicTests(specialty)}; otherwise the standard short test name. Referrals (e.g.`,
    '  endoscopy at another centre) and surgery are not investigations: they go in plan.plan.',
    '- diagnoses: the doctor’s diagnoses, with an ICD-10 code when you are sure of it, else null. certainty is',
    '  provisional when the doctor says suspected, probable, likely or rule out.',
    '- follow_up_days: days until the next visit when said ("review after 2 weeks" = 14), else null.',
    '- confidence (0 to 1) for every item: below 0.85 when a word was unclear, a drug or test name had to be',
    '  guessed from a mishearing, a number is doubtful, or the eye is uncertain.',
    '',
    'Fields:',
    fields,
  ].join('\n');
}

export interface StructuredField {
  key: string;
  value: string;
  confidence: number;
}

export interface StructuredMedicine {
  heard: string;
  generic: string;
  strength: string | null;
  form: string | null;
  dose: string | null;
  frequency: string | null;
  timing: string | null;
  duration: string | null;
  eye: 'OD' | 'OS' | 'OU' | null;
  /** DIG-129: body site for a topical medicine. Always sent by the model; optional in old test notes. */
  apply_to?: string | null;
  confidence: number;
}

export interface StructuredInvestigation {
  heard: string;
  name: string;
  confidence: number;
}

export interface StructuredDiagnosis {
  label: string;
  icd10_code: string | null;
  certainty: 'provisional' | 'final';
  eye: 'OD' | 'OS' | 'OU' | null;
  confidence: number;
}

/** What the model returns (validated by the JSON schema below). */
export interface StructuredNote {
  fields: StructuredField[];
  medicines: StructuredMedicine[];
  investigations: StructuredInvestigation[];
  diagnoses: StructuredDiagnosis[];
  follow_up_days: number | null;
}

const nullable = (type: string) => ({ type: [type, 'null'] });
const confidence = { type: 'number' };
const eyeSide = { anyOf: [{ type: 'string', enum: ['OD', 'OS', 'OU'] }, { type: 'null' }] };

export function structureSchema(specialty: Specialty): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['fields', 'medicines', 'investigations', 'diagnoses', 'follow_up_days'],
    properties: {
      fields: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['key', 'value', 'confidence'],
          properties: {
            key: { type: 'string', enum: fieldSpecs(specialty).map((f) => f.key) },
            value: { type: 'string' },
            confidence,
          },
        },
      },
      medicines: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: [
            'heard',
            'generic',
            'strength',
            'form',
            'dose',
            'frequency',
            'timing',
            'duration',
            'eye',
            'apply_to',
            'confidence',
          ],
          properties: {
            heard: { type: 'string' },
            generic: { type: 'string' },
            strength: nullable('string'),
            form: nullable('string'),
            dose: nullable('string'),
            frequency: nullable('string'),
            timing: nullable('string'),
            duration: nullable('string'),
            eye: eyeSide,
            apply_to: nullable('string'),
            confidence,
          },
        },
      },
      investigations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['heard', 'name', 'confidence'],
          properties: { heard: { type: 'string' }, name: { type: 'string' }, confidence },
        },
      },
      diagnoses: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'icd10_code', 'certainty', 'eye', 'confidence'],
          properties: {
            label: { type: 'string' },
            icd10_code: nullable('string'),
            certainty: { type: 'string', enum: ['provisional', 'final'] },
            eye: eyeSide,
            confidence,
          },
        },
      },
      follow_up_days: nullable('integer'),
    },
  };
}
