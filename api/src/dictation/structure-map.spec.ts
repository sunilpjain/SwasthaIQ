import type { Specialty } from '@swasthyaiq/shared';
import { MEDICINES } from '../medicines/catalogue';
import { matchInvestigation, matchMedicine, proposalsFromStructure } from './structure-map';
import { fieldSpecs, structureSchema, structureSystem, type StructuredNote } from './structure-prompt';

const NOW = new Date('2026-12-05T05:00:00.000Z'); // Sat 5 Dec, IST
const empty: StructuredNote = {
  fields: [],
  medicines: [],
  investigations: [],
  diagnoses: [],
  follow_up_days: null,
};
const note = (n: Partial<StructuredNote>): StructuredNote => ({ ...empty, ...n });
const med = (m: Partial<StructuredNote['medicines'][number]>): StructuredNote['medicines'][number] => ({
  heard: '',
  generic: '',
  strength: null,
  form: null,
  dose: null,
  frequency: null,
  timing: null,
  duration: null,
  eye: null,
  apply_to: null,
  confidence: 0.95,
  ...m,
});

describe('dictation structuring map (DIG-59)', () => {
  it('asks only for the specialty’s own fields', () => {
    const gastro = fieldSpecs('gastro').map((f) => f.key);
    const eye = fieldSpecs('eye').map((f) => f.key);
    expect(gastro).toEqual(expect.arrayContaining(['gastro.per_abdomen', 'plan.plan', 'exam.general']));
    expect(gastro).not.toContain('eye.re_iop');
    expect(eye).toEqual(
      expect.arrayContaining(['eye.re_iop', 'eye.le_lens', 'eye.re_va_unaided', 'plan.plan']),
    );
    expect(eye).not.toContain('gastro.per_abdomen');
    const schema = structureSchema('eye') as {
      properties: { fields: { items: { properties: { key: { enum: string[] } } } } };
    };
    expect(schema.properties.fields.items.properties.key.enum).toEqual(eye);
  });

  it('gives gastro and eye the local and systemic boxes too; gastro keeps its own P/A field (DIG-135)', () => {
    const boxes = ['exam.local', 'exam.cvs', 'exam.rs', 'exam.cns', 'exam.systemic_other'];
    const gastro = fieldSpecs('gastro');
    const eye = fieldSpecs('eye');
    expect(gastro.map((f) => f.key)).toEqual(expect.arrayContaining(boxes));
    expect(gastro.map((f) => f.key)).not.toContain('exam.pa');
    expect(gastro.map((f) => f.key)).not.toContain('gastro.other_systems');
    expect(eye.map((f) => f.key)).toEqual(expect.arrayContaining([...boxes, 'exam.pa']));
    expect(eye.find((f) => f.key === 'exam.local')?.hint).toMatch(/outside the eyes/);
  });

  it('gives the new specialties the general fields and their own clinic name (DIG-115)', () => {
    for (const s of ['general_medicine', 'paediatrics', 'orthopaedics', 'pain', 'gynaecology'] as const) {
      const keys = fieldSpecs(s).map((f) => f.key);
      expect(keys).toEqual(
        expect.arrayContaining([
          'exam.general',
          'exam.local',
          'exam.cvs',
          'exam.rs',
          'exam.cns',
          'exam.pa',
          'exam.systemic_other',
          'plan.plan',
        ]),
      );
      // DIG-135: the combined box is only for visits recorded before the split.
      expect(keys).not.toContain('exam.systemic');
      expect(keys.some((k) => k.startsWith('gastro.') || k.startsWith('eye.'))).toBe(false);
    }
    expect(structureSystem('orthopaedics')).toContain('an Indian orthopaedics clinic');
    expect(structureSystem('gastro')).toContain('an Indian surgical gastroenterology clinic');
    expect(structureSystem('eye')).toContain('an Indian ophthalmology clinic');
  });

  it('asks for the pain score after the vitals where the specialty records one (DIG-123)', () => {
    const ortho = fieldSpecs('orthopaedics').map((f) => f.key);
    expect(ortho.slice(ortho.indexOf('vitals.rbs') + 1, ortho.indexOf('vitals.rbs') + 3)).toEqual([
      'pain.score',
      'pain.side',
    ]);
    expect(fieldSpecs('pain').map((f) => f.key)).toContain('pain.worse_with');
    for (const s of ['gastro', 'eye', 'paediatrics', 'gynaecology'] as const) {
      expect(fieldSpecs(s).some((f) => f.key.startsWith('pain.'))).toBe(false);
    }
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'pain.score', value: '6/10', confidence: 0.95 },
          { key: 'pain.side', value: 'right', confidence: 0.95 },
          { key: 'pain.site', value: 'Knee', confidence: 0.95 },
        ],
      }),
      'orthopaedics',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [`${i.section}.${i.key}`, i.value, i.confidence])).toEqual([
      ['pain.score', '6', 0.95],
      ['pain.side', 'Right', 0.95],
      ['pain.site', 'Knee', 0.95],
    ]);
    const odd = proposalsFromStructure(
      note({ fields: [{ key: 'pain.score', value: '12', confidence: 0.95 }] }),
      'pain',
      MEDICINES,
      NOW,
    );
    expect(odd[0]?.confidence).toBeLessThan(0.85);
  });

  it('DIG-130: urology can dictate the IPSS total and QoL, after the vitals and pain', () => {
    const uro = fieldSpecs('urology').map((f) => f.key);
    const after = uro.indexOf('pain.worse_with') + 1;
    expect(uro.slice(after, after + 2)).toEqual(['ipss.total', 'ipss.qol']);
    for (const s of ['gastro', 'eye', 'dermatology', 'orthopaedics'] as const) {
      expect(fieldSpecs(s).some((f) => f.key.startsWith('ipss.'))).toBe(false);
    }
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'ipss.total', value: '14/35', confidence: 0.95 },
          { key: 'ipss.qol', value: '9', confidence: 0.95 },
        ],
      }),
      'urology',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [`${i.section}.${i.key}`, i.value])).toEqual([
      ['ipss.total', '14'],
      ['ipss.qol', '9'],
    ]);
    expect(items[0]?.confidence).toBe(0.95);
    expect(items[1]?.confidence).toBeLessThan(0.85); // QoL is 0–6
  });

  it('DIG-131: urology findings after the systemic exam, with range and stone checks', () => {
    const uro = fieldSpecs('urology').map((f) => f.key);
    const after = uro.indexOf('exam.systemic_other') + 1;
    expect(uro.slice(after, after + 2)).toEqual(['uro.prostate_size', 'uro.prostate_consistency']);
    expect(uro).toContain('uro.stones');
    expect(fieldSpecs('dermatology').some((f) => f.key.startsWith('uro.'))).toBe(false);
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'uro.prostate_size', value: '45 g', confidence: 0.95 },
          { key: 'uro.prostate_consistency', value: 'Firm', confidence: 0.95 },
          { key: 'uro.qmax', value: '90', confidence: 0.95 },
          { key: 'uro.pvr', value: '120 ml', confidence: 0.95 },
          { key: 'uro.stones', value: 'Right · Lower ureter · 6 mm; Left · Kidney · 3mm', confidence: 0.95 },
        ],
      }),
      'urology',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [`${i.section}.${i.key}`, i.value, i.confidence < 0.85])).toEqual([
      ['uro.prostate_size', '45', false],
      ['uro.prostate_consistency', 'Firm', false],
      ['uro.qmax', '90', true], // Qmax 0–60: amber, kept as said
      ['uro.pvr', '120', false],
      ['uro.stones', 'Right · Lower ureter · 6 mm\nLeft · Kidney · 3 mm', false],
    ]);
    const loose = proposalsFromStructure(
      note({ fields: [{ key: 'uro.stones', value: 'right lower ureter 6 mm', confidence: 0.95 }] }),
      'urology',
      MEDICINES,
      NOW,
    );
    expect(loose.map((i) => [i.value, i.confidence < 0.85])).toEqual([['right lower ureter 6 mm', true]]);
  });

  it('DIG-133: dermatology lesions after the systemic exam, tidied, amber when incomplete', () => {
    const derm = fieldSpecs('dermatology').map((f) => f.key);
    expect(derm[derm.indexOf('exam.systemic_other') + 1]).toBe('derm.lesions');
    expect(fieldSpecs('urology').some((f) => f.key === 'derm.lesions')).toBe(false);
    const run = (value: string) =>
      proposalsFromStructure(
        note({ fields: [{ key: 'derm.lesions', value, confidence: 0.95 }] }),
        'dermatology',
        MEDICINES,
        NOW,
      ).map((i) => [`${i.section}.${i.key}`, i.value, i.confidence < 0.85]);
    expect(run('plaque, scale · erythematous · symmetrical, extensor · arm · both · 3cm')).toEqual([
      ['derm.lesions', 'Plaque, Scale · Erythematous · Symmetrical, Extensor · Arm · Both · 3 cm', false],
    ]);
    // No site: kept, but for the doctor to finish.
    expect(run('Papule · Skin-coloured · umbilicated')).toEqual([
      ['derm.lesions', 'Papule · Skin-coloured · umbilicated', true],
    ]);
  });

  it('asks paediatrics for length, height and head after the weight (DIG-119)', () => {
    const paeds = fieldSpecs('paediatrics').map((f) => f.key);
    const at = paeds.indexOf('vitals.weight_kg');
    expect(paeds.slice(at + 1, at + 4)).toEqual([
      'vitals.length_cm',
      'vitals.height_cm',
      'vitals.head_circ_cm',
    ]);
    for (const s of ['gastro', 'eye', 'general_medicine', 'orthopaedics'] as const) {
      expect(fieldSpecs(s).map((f) => f.key)).not.toContain('vitals.length_cm');
    }
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'vitals.length_cm', value: '72 cm', confidence: 0.95 },
          { key: 'vitals.head_circ_cm', value: '450', confidence: 0.95 },
        ],
      }),
      'paediatrics',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [`${i.section}.${i.key}`, i.value])).toEqual([
      ['vitals.length_cm', '72'],
      ['vitals.head_circ_cm', '450'],
    ]);
    expect(items[0]?.confidence).toBe(0.95);
    expect(items[1]?.confidence).toBeLessThan(0.85); // 450 cm: for the doctor to check
  });

  it('keeps known fields in note order, merges repeats and drops unknown keys and blank values', () => {
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'plan.advice', value: 'Small frequent meals', confidence: 0.9 },
          { key: 'complaint.chief_complaint', value: '  Epigastric pain for 3 months ', confidence: 0.95 },
          { key: 'complaint.chief_complaint', value: 'No vomiting', confidence: 0.88 },
          { key: 'eye.re_iop', value: '18', confidence: 0.9 }, // not a gastro field
          { key: 'exam.general', value: '   ', confidence: 0.9 },
        ],
      }),
      'gastro',
      MEDICINES,
      NOW,
    );
    expect(items).toEqual([
      {
        section: 'complaint',
        key: 'chief_complaint',
        value: 'Epigastric pain for 3 months; No vomiting',
        confidence: 0.88,
      },
      { section: 'plan', key: 'advice', value: 'Small frequent meals', confidence: 0.9 },
    ]);
  });

  it('takes only the chip values of choice fields', () => {
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'plan.plan_type', value: 'surgery', confidence: 0.9 },
          { key: 'gastro.alarm_features', value: 'weight loss, fever, Jaundice', confidence: 0.9 },
          { key: 'eye.purpose', value: 'Pre-op', confidence: 0.9 }, // eye only
        ],
      }),
      'gastro',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [i.key, i.value])).toEqual([
      ['alarm_features', 'Weight loss, Jaundice'],
      ['plan_type', 'Surgery'],
    ]);
    const none = proposalsFromStructure(
      note({ fields: [{ key: 'gastro.alarm_features', value: 'None', confidence: 0.9 }] }),
      'gastro',
      MEDICINES,
      NOW,
    );
    expect(none[0]?.value).toBe('None');
  });

  it('leaves out a chip the model is unsure of (a guess, not something said)', () => {
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'eye.purpose', value: 'Consultation', confidence: 0.6 },
          { key: 'eye.iop_method', value: 'NCT', confidence: 0.9 },
        ],
      }),
      'eye',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => i.key)).toEqual(['iop_method']);
  });

  it('strips units from vitals and marks a doubtful number amber', () => {
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'vitals.pulse', value: '820 /min', confidence: 0.95 },
          { key: 'vitals.bp', value: '130/80 mmHg', confidence: 0.95 },
        ],
      }),
      'gastro',
      MEDICINES,
      NOW,
    );
    expect(items).toEqual([
      { section: 'vitals', key: 'bp', value: '130/80', confidence: 0.95 },
      { section: 'vitals', key: 'pulse', value: '820', confidence: 0.6 },
    ]);
  });

  it('keeps a high IOP confident (a finding, not a typo) but not an impossible one', () => {
    const items = proposalsFromStructure(
      note({
        fields: [
          { key: 'eye.re_iop', value: '28 mmHg', confidence: 0.95 },
          { key: 'eye.le_iop', value: '180', confidence: 0.95 },
        ],
      }),
      'eye',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [i.key, i.value, i.confidence])).toEqual([
      ['re_iop', '28', 0.95],
      ['le_iop', '180', 0.6],
    ]);
  });

  it('matches medicines to the catalogue, own specialty and spoken strength first', () => {
    expect(matchMedicine(MEDICINES, 'gastro', 'Pantoprazole', '40 mg')?.id).toBe('pantoprazole-40-tab');
    expect(matchMedicine(MEDICINES, 'gastro', 'pantoprazole', null)?.id).toBe('pantoprazole-40-tab');
    expect(matchMedicine(MEDICINES, 'gastro', 'pantoprazole', '400 mg')).toBeNull();
    expect(matchMedicine(MEDICINES, 'gastro', 'unknownzole', null)).toBeNull();
  });

  it('proposes Rx lines with the spoken sig over the catalogue defaults, and flags corrected names', () => {
    const items = proposalsFromStructure(
      note({
        medicines: [
          med({ heard: 'pantoprazole 40', generic: 'pantoprazole', strength: '40 mg', duration: '8 weeks' }),
          med({ heard: 'Pan D', generic: 'pantoprazole', strength: '40 mg' }),
          med({ heard: 'xyzomab', generic: 'xyzomab', form: 'Injection' }),
        ],
      }),
      'gastro',
      MEDICINES,
      NOW,
    );
    expect(items).toHaveLength(3);
    const [a, b, c] = items;
    expect(a).toMatchObject({ section: 'rx', key: 'medicine', confidence: 0.95 });
    expect(a?.payload).toMatchObject({
      kind: 'rx_line',
      line: {
        medicineId: 'pantoprazole-40-tab',
        medicineGeneric: 'pantoprazole 40 mg',
        frequency: '1-0-0-0',
        timing: '30 min before breakfast',
        duration: '8 weeks',
      },
    });
    expect(a?.value).toBe(
      'Pantoprazole 40 mg · Tablet · 1 · 1-0-0-0 · oral · 30 min before breakfast · 8 weeks · Qty 56',
    );
    expect(b?.confidence).toBe(0.8);
    expect(b?.value).toMatch(/\(heard “Pan D”\)$/);
    expect(c?.confidence).toBe(0.7);
    expect(c?.payload).toMatchObject({ kind: 'rx_line', line: { medicineId: null, form: 'Injection' } });
    expect(c?.value).toMatch(/not on the clinic list/);
  });

  it('ties eye drops to the eye said, stored as RE / LE / BE', () => {
    const [item] = proposalsFromStructure(
      note({
        medicines: [
          med({
            heard: 'Ola Patadine',
            generic: 'olopatadine',
            frequency: '1-0-0-1',
            eye: 'OU',
            confidence: 0.9,
          }),
        ],
      }),
      'eye',
      MEDICINES,
      NOW,
    );
    expect(item?.payload).toMatchObject({
      kind: 'rx_line',
      line: { route: 'eye', eye: 'BE', frequency: '1-0-0-1' },
    });
    expect(item?.confidence).toBe(0.8); // "Ola Patadine" → olopatadine is a correction: the doctor checks it
  });

  it('DIG-129: topical lines keep where to apply; urology and skin get their own exam wording', () => {
    const items = proposalsFromStructure(
      note({
        medicines: [
          med({
            heard: 'clobetasol',
            generic: 'clobetasol propionate',
            strength: '0.05%',
            apply_to: 'both elbows',
          }),
          med({ heard: 'tamsulosin', generic: 'tamsulosin', apply_to: 'elbow' }),
          med({ heard: 'sertaconazole', generic: 'sertaconazole', form: 'Cream', apply_to: 'groin' }),
        ],
      }),
      'dermatology',
      MEDICINES,
      NOW,
    );
    const lines = items.map((i) => (i.payload?.kind === 'rx_line' ? i.payload.line : null));
    expect(lines[0]).toMatchObject({ route: 'topical', applyTo: 'both elbows', dose: 'Thin layer' });
    expect(lines[1]?.route).toBe('oral');
    expect(lines[1]?.applyTo).toBeUndefined(); // only topical lines
    expect(lines[2]).toMatchObject({ route: 'topical', applyTo: 'groin' }); // not listed, but a cream
    expect(items[0]?.value).toContain('apply to both elbows');
    expect(items[0]?.confidence).toBe(0.95); // "clobetasol" is clobetasol propionate, not a correction

    // DIG-135: the specialty's own wording is on the local examination; P/A where it differs.
    const hint = (s: Specialty, key = 'exam.local') => fieldSpecs(s).find((f) => f.key === key)?.hint;
    expect(hint('urology')).toMatch(/DRE/);
    expect(hint('dermatology')).toMatch(/macule/);
    expect(hint('orthopaedics')).toMatch(/McMurray/);
    expect(hint('pain')).toMatch(/SLR/);
    expect(hint('paediatrics')).toMatch(/fontanelle/);
    expect(hint('general_medicine')).toMatch(/affected part/);
    expect(hint('gynaecology', 'exam.pa')).toMatch(/fundal height/);
    expect(hint('urology', 'exam.pa')).toMatch(/renal angle/);
    expect(hint('orthopaedics', 'exam.pa')).toMatch(/tenderness, guarding/);
    expect(hint('general_medicine', 'exam.cvs')).toMatch(/heart sounds/);
    expect(structureSystem('dermatology')).toContain('an Indian dermatology clinic');
    expect(structureSystem('urology')).toContain('apply_to');
  });

  it('matches tests to the clinic’s chips and lab list, flagging unknown or corrected names', () => {
    expect(matchInvestigation('usg abdomen', 'gastro')).toEqual({ testName: 'USG abdomen', testCode: null });
    expect(matchInvestigation('Hemoglobin', 'gastro')).toEqual({ testName: 'Haemoglobin', testCode: 'HB' });
    expect(matchInvestigation('OCT macula', 'gastro')).toEqual({ testName: 'OCT macula', testCode: null });
    // DIG-115: a new specialty finds its own chips and the other clinics' chips.
    expect(matchInvestigation('x-ray', 'orthopaedics')).toEqual({ testName: 'X-ray', testCode: null });
    expect(matchInvestigation('USG abdomen', 'gynaecology')).toEqual({
      testName: 'USG abdomen',
      testCode: null,
    });
    const items = proposalsFromStructure(
      note({
        investigations: [
          { heard: 'USG abdomen', name: 'USG abdomen', confidence: 0.95 },
          { heard: 'sonography of abdomen', name: 'USG abdomen', confidence: 0.95 }, // same test twice
          { heard: 'mammography', name: 'Meibography', confidence: 0.9 },
        ],
      }),
      'eye',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [i.value, i.confidence])).toEqual([
      ['USG abdomen', 0.95],
      ['Meibography (not on the clinic list; heard “mammography”)', 0.7],
    ]);
  });

  it('codes diagnoses only with a valid ICD-10 code, eye tags only for eye', () => {
    const items = proposalsFromStructure(
      note({
        diagnoses: [
          {
            label: 'gastro-oesophageal reflux disease',
            icd10_code: 'k21.9',
            certainty: 'final',
            eye: null,
            confidence: 0.9,
          },
          {
            label: 'Gallstones',
            icd10_code: 'gallbladder',
            certainty: 'provisional',
            eye: 'OD',
            confidence: 0.9,
          },
        ],
      }),
      'gastro',
      MEDICINES,
      NOW,
    );
    expect(items.map((i) => [i.value, i.payload])).toEqual([
      [
        'K21.9 Gastro-oesophageal reflux disease',
        {
          kind: 'diagnosis',
          diagnosis: {
            kind: 'icd10',
            icd10Code: 'K21.9',
            label: 'Gastro-oesophageal reflux disease',
            certainty: 'final',
          },
        },
      ],
      [
        'Gallstones (Provisional)',
        {
          kind: 'diagnosis',
          diagnosis: { kind: 'misc', icd10Code: null, label: 'Gallstones', certainty: 'provisional' },
        },
      ],
    ]);
  });

  it('turns follow-up days into an IST date, and ignores nonsense', () => {
    const [f] = proposalsFromStructure(note({ follow_up_days: 14 }), 'gastro', MEDICINES, NOW);
    expect(f).toMatchObject({
      section: 'plan',
      key: 'follow_up',
      value: 'In 2 weeks · Sat 19 Dec',
      payload: { kind: 'follow_up', date: '2026-12-19' },
    });
    expect(proposalsFromStructure(note({ follow_up_days: 0 }), 'gastro', MEDICINES, NOW)).toEqual([]);
    expect(proposalsFromStructure(note({ follow_up_days: 4000 }), 'gastro', MEDICINES, NOW)).toEqual([]);
  });
});
