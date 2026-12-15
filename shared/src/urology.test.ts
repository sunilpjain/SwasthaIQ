import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReview,
  labTestByCode,
  matchLabTestName,
  parseStones,
  SPECIALTIES,
  SPECIALTY,
  stonePhrase,
  stonesValue,
  stoneWarning,
  URO_FIELD,
  urologyAttention,
  urologyLines,
  urologySummaryLine,
  uroWarning,
  type UrologySummary,
} from './index';

const f = (o: Record<string, string>) =>
  Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));

test('range checks warn outside the usual range, never for an empty box (DIG-131)', () => {
  const table: [string, string, string | null][] = [
    [URO_FIELD.qmax, '9', null],
    [URO_FIELD.qmax, '0', null],
    [URO_FIELD.qmax, '60', null],
    [URO_FIELD.qmax, '61', 'Qmax 0–60 ml/s'],
    [URO_FIELD.qmax, 'poor', 'Qmax 0–60 ml/s'],
    [URO_FIELD.qmax, '', null],
    [URO_FIELD.pvr, '120 ml', null],
    [URO_FIELD.pvr, '1600', 'PVR 0–1500 ml'],
    [URO_FIELD.voided, '1200', 'Voided volume 0–1000 ml'],
    [URO_FIELD.prostateSize, '45 g', null],
    [URO_FIELD.prostateSize, '3', 'Prostate size 5–300 g'],
    [URO_FIELD.consistency, 'Firm', null],
  ];
  for (const [key, value, want] of table) assert.equal(uroWarning(key, value), want, `${key} ${value}`);
});

test('stones: one line each, read back and phrased for the summary', () => {
  const stones = parseStones('Right · Lower ureter · 6 mm\nBoth · Kidney · 4 mm\nLeft · Bladder');
  assert.deepEqual(stones, [
    { side: 'Right', location: 'Lower ureter', size: '6' },
    { side: 'Both', location: 'Kidney', size: '4' },
    { side: 'Left', location: 'Bladder', size: '' },
  ]);
  assert.equal(stonesValue(stones), 'Right · Lower ureter · 6 mm\nBoth · Kidney · 4 mm\nLeft · Bladder');
  assert.deepEqual(stones.map(stonePhrase), [
    'Right lower ureteric stone 6 mm',
    'Bilateral renal stones 4 mm',
    'Left bladder stone',
  ]);
  assert.equal(stoneWarning({ side: 'Left', location: 'Kidney', size: '150' }), 'Stone 1–100 mm');
  assert.equal(stoneWarning(stones[0]!), null);
});

test('note and print lines show what was recorded at the visit', () => {
  assert.deepEqual(
    urologyLines(
      f({
        [URO_FIELD.prostateSize]: '45',
        [URO_FIELD.consistency]: 'Firm',
        [URO_FIELD.nodule]: 'No',
        [URO_FIELD.medianSulcus]: 'Obliterated',
        [URO_FIELD.qmax]: '9',
        [URO_FIELD.pvr]: '120',
        [URO_FIELD.stones]: 'Right · Lower ureter · 6 mm',
      }),
    ).map((l) => l.text),
    [
      'Prostate (DRE): 45 g, firm, no nodule, median sulcus obliterated',
      'Uroflowmetry: Qmax 9 ml/s, PVR 120 ml',
      'Right lower ureteric stone 6 mm',
    ],
  );
  assert.deepEqual(urologyLines({}), []);
  const review = buildReview({
    specialty: 'urology',
    fields: { [URO_FIELD.qmax]: { value: '9', source: 'typed', confirmed: true } },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-15T05:00:00Z'),
  } as unknown as Parameters<typeof buildReview>[0]);
  assert.deepEqual(
    review.sections.find((s) => s.title === 'Urology findings')?.lines.map((l) => l.text),
    ['Uroflowmetry: Qmax 9 ml/s'],
  );
});

test('the Urology card line, amber on PSA > 4, Qmax < 10 or PVR > 100', () => {
  const u: UrologySummary = {
    psa: { value: 4.2, date: '2026-11-30', previous: 3.1 },
    qmax: { value: 9, date: '2026-11-30' },
    pvr: { value: 120, date: '2026-11-30' },
    stones: { lines: ['Right · Lower ureter · 6 mm'], date: '2026-11-30' },
  };
  assert.equal(
    urologySummaryLine(u),
    'PSA 4.2 (was 3.1) · Qmax 9 ml/s · PVR 120 ml · Right lower ureteric stone 6 mm',
  );
  assert.equal(urologyAttention(u), true);
  const fine: UrologySummary = {
    psa: { value: 1.2, date: '2026-11-30', previous: null },
    qmax: { value: 18, date: '2026-11-30' },
    pvr: { value: 30, date: '2026-11-30' },
    stones: null,
  };
  assert.equal(urologySummaryLine(fine), 'PSA 1.2 · Qmax 18 ml/s · PVR 30 ml');
  assert.equal(urologyAttention(fine), false);
  assert.equal(urologySummaryLine({ psa: null, qmax: null, pvr: null, stones: null }), null);
});

test('PSA is a standard lab test, read from reports; only urology records the findings', () => {
  assert.equal(labTestByCode('PSA')?.unit, 'ng/mL');
  assert.equal(matchLabTestName('Prostate Specific Antigen (Total)'), 'PSA');
  assert.equal(matchLabTestName('S. PSA'), 'PSA');
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].urologyFindings),
    ['urology'],
  );
});
