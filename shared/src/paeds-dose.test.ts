import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRx,
  doseNotes,
  doseWeight,
  mgPerDose,
  mgPerMl,
  mlDoseChips,
  paedsDoseCheck,
  type Medicine,
  type RxLineInput,
} from './index';

const para: Medicine = {
  id: 'paracetamol-250-susp',
  specialty: 'paediatrics',
  generic: 'paracetamol',
  strength: '250 mg/5 ml',
  form: 'Oral suspension',
  route: 'oral',
  therapeuticClass: 'analgesic',
  allergyClasses: [],
  pregnancyRule: 'safe',
  paedsDose: { mgPerKgDay: [30, 60], maxSingleMg: 1000, maxDailyMg: 4000 },
  defaults: { dose: '5 ml', frequency: '1-1-1-1', timing: null, duration: '3 days' },
};
const line = (o: Partial<RxLineInput> = {}): RxLineInput => ({
  id: 'l1',
  medicineId: para.id,
  route: 'oral',
  medicineGeneric: 'paracetamol 250 mg/5 ml',
  form: 'Oral suspension',
  eye: null,
  dose: '5 ml',
  frequency: '1-1-1-1',
  timing: null,
  duration: '3 days',
  taper: null,
  instructionsEn: null,
  instructionsLocal: null,
  instructionsLanguage: null,
  ...o,
});

test('liquid strengths and doses in ml, mg or tablets (DIG-122)', () => {
  assert.equal(mgPerMl('250 mg/5 ml'), 50);
  assert.equal(mgPerMl('100 mg/ml'), 100);
  assert.equal(mgPerMl('200 mg + 28.5 mg/5 ml'), 40);
  assert.equal(mgPerMl('500 mg'), null);
  assert.equal(mgPerDose({ dose: '7.5 ml', form: 'Syrup' }, '250 mg/5 ml'), 375);
  assert.equal(mgPerDose({ dose: '0.6 ml', form: 'Oral drops' }, '100 mg/ml'), 60);
  assert.equal(mgPerDose({ dose: '250 mg', form: 'Syrup' }, '250 mg/5 ml'), 250);
  assert.equal(mgPerDose({ dose: '½', form: 'Tablet' }, '500 mg'), 250);
  assert.equal(mgPerDose({ dose: '1 sachet', form: 'Sachet' }, '20.5 g'), null);
  assert.deepEqual(mlDoseChips('Oral suspension'), ['2.5 ml', '5 ml', '7.5 ml', '10 ml']);
  assert.deepEqual(mlDoseChips('Oral drops'), ['0.5 ml', '0.6 ml', '1 ml', '1.5 ml']);
  assert.deepEqual(mlDoseChips('Eye drops'), []);
  assert.deepEqual(mlDoseChips('Tablet'), []);
});

test('dose check table: in range, under, over, maximum single and daily, missing weight', () => {
  const table: [string, Partial<RxLineInput>, number | null, string, string | null][] = [
    // 5 ml × 4 = 1000 mg a day; 20 kg → 50 mg/kg/day.
    ['in range', {}, 20, '≈ 50 mg/kg/day (usual 30–60) for 20 kg', null],
    ['under-dose', { frequency: '1-0-0-1' }, 20, '≈ 25 mg/kg/day (usual 30–60) for 20 kg', 'dose:low'],
    ['over-dose', {}, 12, '≈ 83 mg/kg/day (usual 30–60) for 12 kg', 'dose:high'],
    ['maximum single', { dose: '25 ml' }, 80, '≈ 63 mg/kg/day (usual 30–60) for 80 kg', 'dose:max-single'],
    [
      'two at a time',
      { frequency: '2-0-0-2', dose: '12 ml' },
      80,
      '≈ 30 mg/kg/day (usual 30–60) for 80 kg',
      'dose:max-single',
    ],
    ['SOS: per dose only', { frequency: 'SOS' }, 20, '≈ 13 mg/kg a dose for 20 kg', null],
    ['missing weight', {}, null, 'Add weight to check the dose', null],
    [
      'dose not in ml or mg',
      { dose: '1 spoon' },
      20,
      'Write the dose in ml or mg to check it against the weight',
      null,
    ],
  ];
  for (const [name, o, kg, note, rule] of table) {
    const c = paedsDoseCheck(line(o), para, kg);
    assert.equal(c?.note, note, name);
    assert.equal(c?.warning?.rule ?? null, rule, name);
  }
  // Above the daily maximum while each dose and the mg/kg are fine.
  const lowDaily = {
    ...para,
    paedsDose: { mgPerKgDay: [30, 60] as [number, number], maxSingleMg: 1000, maxDailyMg: 3000 },
  };
  assert.equal(paedsDoseCheck(line({ dose: '20 ml' }), lowDaily, 90)?.warning?.rule, 'dose:max-daily');
  // No range (fixed-dose or other specialties' medicines): no check at all.
  assert.equal(paedsDoseCheck(line(), { ...para, paedsDose: undefined }, 20), null);
});

test('the weight: this visit’s, else the latest in the last 30 days', () => {
  const recorded = [
    { date: '2026-11-01', weightKg: 11 },
    { date: '2026-12-01', weightKg: 12 },
    { date: '2026-12-05', weightKg: null },
  ];
  assert.equal(doseWeight('12.4', recorded, '2026-12-15'), 12.4);
  assert.equal(doseWeight('', recorded, '2026-12-15'), 12);
  assert.equal(doseWeight(undefined, recorded, '2027-01-05'), null);
});

test('checkRx warns only for a child, as kind "dose"; notes by line', () => {
  const input = { lines: [line()], catalogue: [para], allergies: [], otherRx: [] };
  assert.deepEqual(checkRx(input), []);
  assert.deepEqual(
    checkRx({ ...input, child: { weightKg: 12 } }).map((w) => [w.kind, w.rule]),
    [['dose', 'dose:high']],
  );
  // A typed line is matched by generic name and form.
  const typed = line({ medicineId: null, medicineGeneric: 'paracetamol' });
  assert.deepEqual(doseNotes([typed], [para], { weightKg: 20 }), {
    l1: '≈ 50 mg/kg/day (usual 30–60) for 20 kg',
  });
  assert.deepEqual(doseNotes([line()], [para], null), {});
});
