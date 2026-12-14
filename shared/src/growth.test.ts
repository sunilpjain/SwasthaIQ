import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ageDays,
  centileFor,
  growthChart,
  growthFalls,
  growthLines,
  growthNumber,
  isCentile,
  latestGrowth,
  lmsZ,
  normalCdf,
  ordinal,
  statureField,
  wantsHead,
  type Child,
  type GrowthVisit,
} from './index';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const DOB = '2025-01-01';
const boy: Child = { sex: 'M', dateOfBirth: DOB };
const girl: Child = { sex: 'F', dateOfBirth: DOB };

const centile = (c: ReturnType<typeof centileFor>) => {
  assert.ok(isCentile(c), JSON.stringify(c));
  return c;
};

test('the normal distribution and LMS z-scores', () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normalCdf(-1.880794) - 0.03) < 1e-5);
  assert.ok(Math.abs(normalCdf(1.959964) - 0.975) < 1e-5);
  assert.equal(lmsZ(10, 1, 10, 0.1), 0);
  assert.ok(Math.abs(lmsZ(11, 1, 10, 0.1) - 1) < 1e-9);
  assert.ok(Math.abs(lmsZ(Math.exp(0.1), 0, 1, 0.1) - 1) < 1e-9);
});

// Daily WHO rows (anthro b776d8a1) at days the weekly table skips: [sex, day, L, M, S].
const WHO_DAILY: Record<string, [Child, number, number, number, number][]> = {
  weight: [
    [boy, 100, 0.1682, 6.5699, 0.11588],
    [boy, 365, 0.0645, 9.646, 0.10925],
    [girl, 730, -0.294, 11.4741, 0.12389],
    [girl, 1000, -0.3153, 13.256, 0.12729],
  ],
  head: [
    [boy, 100, 1, 40.8555, 0.02901],
    [boy, 365, 1, 46.0637, 0.02789],
    [girl, 730, 1, 47.1799, 0.02958],
    [girl, 1000, 1, 48.2269, 0.02923],
  ],
  bmi: [
    [boy, 100, -0.0179, 16.9923, 0.08457],
    [boy, 365, -0.4113, 16.7992, 0.08009],
    [girl, 730, -0.5989, 15.4052, 0.08545],
    [girl, 1000, -0.5684, 15.4604, 0.08465],
  ],
};

test('WHO centiles match the daily LMS values within 0.5 of a centile (DIG-119)', () => {
  for (const [measure, rows] of Object.entries(WHO_DAILY)) {
    for (const [child, day, l, m, s] of rows) {
      for (const z of [-2.5, -1, 0, 1.2, 2]) {
        const value = m * Math.pow(1 + l * s * z, 1 / l);
        const c = centile(centileFor(measure as 'weight', value, child, addDays(DOB, day)));
        const expected = normalCdf(z) * 100;
        assert.ok(Math.abs(c.centile! - expected) < 0.5, `${measure} day ${day} z ${z}: ${c.centile}`);
        assert.equal(c.source, 'WHO');
      }
    }
  }
});

test('WHO length and height: the median is the 50th, and posture is adjusted by 0.7 cm', () => {
  // Boy, 365 days, length (lying) M = 75.7391; girl, 1000 days, height (standing) M = 92.8178.
  assert.equal(
    centile(centileFor('stature', 75.7391, boy, addDays(DOB, 365), { lying: true })).text,
    '50th centile',
  );
  assert.equal(
    centile(centileFor('stature', 92.8178, girl, addDays(DOB, 1000), { lying: false })).text,
    '50th centile',
  );
  // The same girl measured lying reads 0.7 cm more: 93.5178 lying is the median too.
  assert.equal(
    centile(centileFor('stature', 93.5178, girl, addDays(DOB, 1000), { lying: true })).text,
    '50th centile',
  );
});

test('WHO weight-for-length and weight-for-height', () => {
  // Girl under 2, length 75.3 cm: M = 9.2048. Boy over 2, height 100.2 cm: M = 15.4137.
  assert.equal(
    centile(centileFor('weightForStature', 9.2048, girl, addDays(DOB, 300), { statureCm: 75.3 })).text,
    '50th centile',
  );
  assert.equal(
    centile(centileFor('weightForStature', 15.4137, boy, addDays(DOB, 1000), { statureCm: 100.2 })).text,
    '50th centile',
  );
});

test('the centile wording and amber, WHO (exact) and IAP (bands)', () => {
  const day365 = addDays(DOB, 365);
  const low = centile(centileFor('weight', 7.4, boy, day365));
  assert.equal(low.warn, 'Below 3rd centile');
  assert.match(low.text, /^(0\.\d|1\.\d|2)\w* centile$/);
  assert.equal(centile(centileFor('weight', 20, boy, day365)).text, 'above 99.9th centile');
  // IAP boy at exactly 10.0 years: weight 50th = 31.1, 75th = 36.3.
  const ten = addDays('2010-01-01', Math.round(10 * 365.25));
  const iapBoy: Child = { sex: 'M', dateOfBirth: '2010-01-01' };
  const cases: [number, string, string | null][] = [
    [20.0, 'below 3rd centile', 'Below 3rd centile'],
    [24.0, '10th–25th centile', null],
    [32.0, '50th–75th centile', null],
    [52.0, 'above 97th centile', 'Above 97th centile'],
  ];
  for (const [kg, text, warn] of cases) {
    const c = centile(centileFor('weight', kg, iapBoy, ten));
    assert.deepEqual([c.source, c.text, c.warn, c.centile], ['IAP', text, warn, null], `${kg} kg`);
  }
  // IAP BMI, girl at 12: 50th = 18.0, adult-equivalent 23 = 20.2, 27 = 24.1.
  const twelve = addDays('2010-01-01', Math.round(12 * 365.25));
  const iapGirl: Child = { sex: 'F', dateOfBirth: '2010-01-01' };
  const bmi = (v: number) => centile(centileFor('bmi', v, iapGirl, twelve));
  assert.equal(bmi(19).text, 'above 50th centile, below adult-equivalent 23');
  assert.deepEqual([bmi(21).text, bmi(21).warn], ['overweight (adult-equivalent 23)', 'Overweight (IAP)']);
  assert.deepEqual([bmi(25).text, bmi(25).warn], ['obese (adult-equivalent 27)', 'Obese (IAP)']);
  assert.equal(bmi(13.6).text, '3rd–5th centile');
  assert.equal(bmi(14).text, '5th–10th centile');
});

test('no centile without a date of birth, for sex O, over 18, or head after 5', () => {
  const d = '2026-12-14';
  assert.deepEqual(centileFor('weight', 9, { sex: 'M', dateOfBirth: null }, d), {
    none: 'add date of birth for centile',
  });
  assert.deepEqual(centileFor('weight', 9, { sex: 'O', dateOfBirth: DOB }, d), {
    none: 'no growth chart for this sex',
  });
  assert.deepEqual(centileFor('weight', 60, { sex: 'M', dateOfBirth: '2000-01-01' }, d), {
    none: 'no growth chart over 18 years',
  });
  assert.deepEqual(centileFor('head', 52, { sex: 'M', dateOfBirth: '2018-01-01' }, d), {
    none: 'head circumference chart to 5 years only',
  });
});

const visit = (date: string, o: Partial<GrowthVisit> = {}): GrowthVisit => ({
  visitId: date,
  date,
  weightKg: null,
  lengthCm: null,
  heightCm: null,
  headCm: null,
  ...o,
});

test('a visit’s lines, e.g. "Weight 9.6 kg · 50th centile"', () => {
  const v = visit(addDays(DOB, 365), { weightKg: 9.646, lengthCm: 75.7391, headCm: 46.0637 });
  const lines = growthLines(v, boy);
  assert.deepEqual(
    lines.map((l) => [l.value, l.centile]),
    [
      ['Weight 9.6 kg', '50th centile'],
      ['Length 75.7 cm', '50th centile'],
      ['Head 46.1 cm', '50th centile'],
      ['BMI 16.8', '50th centile'],
      ['Weight for length', lines[4]!.centile],
    ],
  );
  assert.equal(lines[4]!.measure, 'weightForStature');
  assert.deepEqual(
    growthLines(visit('2026-01-01', { weightKg: 9 }), { sex: 'F', dateOfBirth: null }).map((l) => l.centile),
    ['add date of birth for centile'],
  );
});

test('a fall across two centile lines is marked; one line is not', () => {
  // Boy: 50th at 6 months (M 7.934 at day 182 ≈), then about the 10th at 12 months.
  const m6 = visit(addDays(DOB, 182), { weightKg: 7.93 });
  const m12small = visit(addDays(DOB, 365), { weightKg: 8.3 });
  const m12ok = visit(addDays(DOB, 365), { weightKg: 9.3 });
  const fall = growthFalls([m6, m12small], boy);
  assert.equal(fall.length, 1);
  assert.match(fall[0]!, /^Weight has fallen across [23] centile lines since /);
  assert.deepEqual(growthFalls([m6, m12ok], boy), []);
  assert.deepEqual(growthFalls([m6], boy), []);
});

test('fields: numbers, length or height, head under 3', () => {
  assert.equal(growthNumber('8.2'), 8.2);
  assert.equal(growthNumber(' 75 cm'), 75);
  assert.equal(growthNumber('abc'), null);
  assert.equal(growthNumber('0'), null);
  assert.equal(statureField(boy, 0, addDays(DOB, 700)), 'length');
  assert.equal(statureField(boy, 0, addDays(DOB, 731)), 'height');
  assert.equal(statureField({ sex: 'M', dateOfBirth: null }, 1, '2026-01-01'), 'length');
  assert.equal(wantsHead(boy, 0, addDays(DOB, 1000)), true);
  assert.equal(wantsHead(boy, 0, addDays(DOB, 1100)), false);
  assert.equal(wantsHead({ sex: 'M', dateOfBirth: null }, 4, '2026-01-01'), false);
  assert.equal(ageDays(boy, '2024-12-31'), null);
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 97, 0.4].map(ordinal), [
    '1st',
    '2nd',
    '3rd',
    '4th',
    '11th',
    '12th',
    '13th',
    '21st',
    '22nd',
    '23rd',
    '97th',
    '0.4th',
  ]);
});

test('latest readings and the chart', () => {
  const a = visit(addDays(DOB, 182), { weightKg: 7.9, lengthCm: 67.6, headCm: 43.3 });
  const b = visit(addDays(DOB, 365), { weightKg: 9.6 });
  assert.deepEqual(latestGrowth([a, b]), { ...b, lengthCm: 67.6, headCm: 43.3 });
  assert.equal(latestGrowth([]), null);
  const chart = growthChart('weight', [a, b], boy, addDays(DOB, 400))!;
  assert.equal(chart.source, 'WHO');
  assert.deepEqual(
    chart.curves.map((c) => c.label),
    ['3rd', '10th', '25th', '50th', '75th', '90th', '97th'],
  );
  // The 50th line at birth is the WHO median (3.3464 kg).
  assert.ok(Math.abs(chart.curves[3]!.points[0]![1] - 3.3464) < 1e-3);
  assert.equal(chart.points.length, 2);
  const older = growthChart('bmi', [], { sex: 'F', dateOfBirth: '2015-01-01' }, '2026-12-14')!;
  assert.equal(older.source, 'IAP');
  assert.deepEqual(older.curves.at(-1)!.label, 'Adult-eq 27');
  assert.equal(growthChart('head', [], { sex: 'F', dateOfBirth: '2015-01-01' }, '2026-12-14'), null);
  assert.equal(growthChart('weight', [], { sex: 'F', dateOfBirth: null }, '2026-12-14'), null);
});
