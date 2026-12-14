import { PLAN_TYPES, type Medicine, type VisitDetail } from '@swasthyaiq/shared';
import { findCode } from './icd10/search';
import {
  applyTemplate,
  copyFromVisit,
  patchSummary,
  TEMPLATES,
  templatesFor,
  type NoteNow,
} from './templates';

const med = (id: string, generic: string, route: 'oral' | 'eye' = 'oral'): Medicine => ({
  id,
  specialty: route === 'eye' ? 'eye' : 'gastro',
  generic,
  strength: '1 mg',
  form: route === 'eye' ? 'Eye drops' : 'Tablet',
  route,
  therapeuticClass: 'x',
  allergyClasses: [],
  pregnancyRule: 'safe',
  defaults: { dose: '1', frequency: '1-0-0-0', timing: null, duration: '5 days' },
});
const CATALOGUE = [
  med('pantoprazole-40-tab', 'pantoprazole'),
  med('latanoprost-0005-drops', 'latanoprost', 'eye'),
];
const note = (values: Record<string, string> = {}, o: Partial<NoteNow> = {}): NoteNow => ({
  value: (k) => values[k] ?? '',
  diagnoses: [],
  investigations: [],
  rxLines: [],
  followUp: null,
  ...o,
});
const today = new Date('2026-11-29T05:00:00Z');
let n = 0;
const newId = () => `id-${++n}`;

describe('doctor templates (DIG-54)', () => {
  it('has the four draft templates, two per doctor, with valid codes and plan types', () => {
    expect(templatesFor('saiyam').map((t) => t.name)).toEqual(['GERD follow-up', 'Post-lap chole review']);
    expect(templatesFor('samradnyee').map((t) => t.name)).toEqual([
      'Post-cataract day 7',
      'Glaucoma follow-up',
    ]);
    expect(templatesFor('admin')).toEqual([]);
    for (const t of TEMPLATES) {
      for (const d of t.diagnoses) if (d.icd10Code) expect(findCode(d.icd10Code)).toBeDefined();
      const plan = t.fields['plan.plan_type'];
      if (plan) expect(PLAN_TYPES).toContain(plan);
    }
  });

  it('fills only empty fields and adds what is missing', () => {
    const gerd = TEMPLATES.find((t) => t.id === 'gerd-follow-up')!;
    const p = applyTemplate(
      note({ 'complaint.chief_complaint': 'Typed already' }),
      gerd,
      CATALOGUE,
      today,
      newId,
    );
    expect(p.fields['complaint.chief_complaint']).toBeUndefined();
    expect(p.fields['plan.advice']).toMatch(/Small, frequent meals/);
    expect(p.diagnoses?.[0]).toMatchObject({
      icd10Code: 'K21.9',
      role: 'primary',
      diagnosedOn: '2026-11-29',
    });
    expect(p.rxLines?.[0]).toMatchObject({ medicineId: 'pantoprazole-40-tab', duration: '8 weeks' });
    expect(p.followUp).toBe('2026-12-27');
    expect(patchSummary(p, note())).toBe(
      'Filled 3 fields; added 1 diagnosis, 1 medicine; set the follow-up. Check and edit before signing.',
    );
    // Applying again to the result adds nothing.
    const again = applyTemplate(
      note(Object.fromEntries(Object.keys(gerd.fields).map((k) => [k, 'x'])), {
        diagnoses: p.diagnoses!,
        rxLines: p.rxLines!,
        followUp: p.followUp!,
      }),
      gerd,
      CATALOGUE,
      today,
      newId,
    );
    expect(patchSummary(again, note())).toBe('Nothing to add: those parts are already filled.');
  });

  it('copies history, medicines and diagnoses from the last visit, never today’s complaint', () => {
    const last = {
      fields: [
        {
          section: 'history',
          key: 'past_medical',
          value: 'Diabetes 5 years',
          source: 'typed',
          confirmed: true,
        },
        {
          section: 'complaint',
          key: 'chief_complaint',
          value: 'Old complaint',
          source: 'typed',
          confirmed: true,
        },
      ],
      diagnoses: [
        {
          kind: 'icd10',
          icd10Code: 'K21.9',
          label: 'GERD',
          role: 'primary',
          certainty: 'final',
          eye: null,
          diagnosedOn: '2026-10-01',
        },
      ],
      rxLines: [
        {
          ...CATALOGUE[0],
          id: 'old',
          medicineBrand: 'Pan 40',
          medicineGeneric: 'pantoprazole 40 mg',
          medicineId: 'pantoprazole-40-tab',
          route: 'oral',
          form: 'Tablet',
          eye: null,
          dose: '1',
          frequency: '1-0-0-0',
          timing: null,
          duration: '4 weeks',
          taper: null,
          instructionsEn: null,
          instructionsLocal: null,
          instructionsLanguage: null,
        },
      ],
    } as unknown as VisitDetail;
    const p = copyFromVisit(note(), last, today, newId);
    expect(p.fields).toEqual({ 'history.past_medical': 'Diabetes 5 years' });
    expect(p.diagnoses?.[0]?.diagnosedOn).toBe('2026-10-01'); // the date it was made
    expect(p.rxLines?.[0]).toMatchObject({ medicineGeneric: 'pantoprazole 40 mg' });
    expect(p.rxLines?.[0]?.id).not.toBe('old');
    expect(p.rxLines?.[0]).not.toHaveProperty('medicineBrand');
  });
});
