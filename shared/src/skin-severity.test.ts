import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReview,
  DLQI_QUESTIONS,
  dlqiBand,
  dlqiResult,
  PASI_FIELD_KEYS,
  PASI_REGIONS,
  pasiKey,
  pasiResult,
  type PasiRegion,
  severityFromRows,
  severityLine,
  severitySummaryLine,
  SPECIALTIES,
  SPECIALTY,
} from './index';

type Region = [e: number, i: number, s: number, a: number];
const pasi = (regions: Partial<Record<PasiRegion, Region | (number | '')[]>>) => {
  const out: Record<string, { value: string }> = {};
  for (const [r, v] of Object.entries(regions) as [PasiRegion, (number | '')[]][]) {
    (['e', 'i', 's', 'a'] as const).forEach((p, n) => {
      out[pasiKey(r, p)] = { value: v[n] === undefined ? '' : String(v[n]) };
    });
  }
  return out;
};
const dlqi = (...a: (number | string)[]) =>
  Object.fromEntries(
    DLQI_QUESTIONS.map((q, i) => [q.key, { value: a[i] === undefined ? '' : String(a[i]) }]),
  );

test('PASI: worked examples with the region weights 0.1, 0.2, 0.3, 0.4 (DIG-134)', () => {
  assert.deepEqual(
    PASI_REGIONS.map((r) => r.weight),
    [0.1, 0.2, 0.3, 0.4],
  );
  const cases: [string, Parameters<typeof pasi>[0], number | null][] = [
    // head 0.1×(2+1+1)×2 = 0.8; upper 0.2×5×3 = 3.0; trunk 0.3×7×2 = 4.2; lower 0.4×8×4 = 12.8
    [
      'all four regions',
      { head: [2, 1, 1, 2], upper: [2, 2, 1, 3], trunk: [3, 2, 2, 2], lower: [3, 3, 2, 4] },
      20.8,
    ],
    [
      'the maximum',
      { head: [4, 4, 4, 6], upper: [4, 4, 4, 6], trunk: [4, 4, 4, 6], lower: [4, 4, 4, 6] },
      72,
    ],
    ['lower limbs only (blank regions count as clear)', { lower: [2, 2, 2, 2] }, 4.8],
    ['head only, one decimal', { head: [1, 1, 1, 1] }, 0.3],
    ['plaques with no area score 0', { trunk: [3, 3, 3, 0] }, 0],
    ['clear', { head: [0, 0, 0, 0] }, 0],
    ['a region part-scored is incomplete', { head: [2, 1, 1, 2], trunk: [3, 2] }, null],
    ['area over 6 is not a score', { head: [2, 1, 1, 7] }, null],
    ['severity over 4 is not a score', { head: [5, 1, 1, 2] }, null],
  ];
  for (const [name, fields, total] of cases) {
    assert.equal(pasiResult(pasi(fields))?.total ?? null, total, name);
  }
  assert.equal(pasiResult({}), null);
  assert.equal(PASI_FIELD_KEYS.length, 16);
});

test('DLQI: total 0–30 with the standard bands; partly filled is incomplete (DIG-134)', () => {
  const bands: [number, string][] = [
    [0, 'no effect'],
    [1, 'no effect'],
    [2, 'small effect'],
    [5, 'small effect'],
    [6, 'moderate effect'],
    [10, 'moderate effect'],
    [11, 'very large effect'],
    [20, 'very large effect'],
    [21, 'extremely large effect'],
    [30, 'extremely large effect'],
  ];
  for (const [n, band] of bands) assert.equal(dlqiBand(n), band, String(n));
  assert.deepEqual(dlqiResult(dlqi(1, 1, 0, 1, 0, 0, 1, 1, 0, 2)), {
    total: 7,
    band: 'moderate effect',
    answered: 10,
  });
  assert.deepEqual(dlqiResult(dlqi(3, 3, 3, 3, 3, 3, 3, 3, 3, 3)), {
    total: 30,
    band: 'extremely large effect',
    answered: 10,
  });
  assert.deepEqual(dlqiResult(dlqi(1, 2, 3)), { total: null, band: null, answered: 3 });
  assert.equal(dlqiResult(dlqi(4))?.answered ?? 0, 0, '4 is not an answer');
  assert.equal(dlqiResult({}), null);
});

test('note and print line: "PASI 8.4 · DLQI 6/30"; either may be left out (DIG-134)', () => {
  const p = pasi({ upper: [2, 2, 1, 2], trunk: [2, 2, 2, 2] }); // 2.0 + 3.6 = 5.6
  const d = dlqi(1, 1, 0, 1, 0, 0, 1, 1, 0, 1); // 6
  assert.equal(severityLine({ ...p, ...d }), 'PASI 5.6 · DLQI 6/30');
  assert.equal(severityLine(p), 'PASI 5.6');
  assert.equal(severityLine(d), 'DLQI 6/30');
  assert.equal(severityLine(dlqi(1, 1)), 'DLQI incomplete (2 of 10)');
  assert.equal(severityLine(pasi({ head: [1] })), 'PASI incomplete');
  assert.equal(severityLine({}), null);

  const review = buildReview({
    specialty: 'dermatology',
    fields: { ...p, ...d },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-15T05:00:00Z'),
  } as unknown as Parameters<typeof buildReview>[0]);
  const sev = review.sections.find((s) => s.title === 'Severity');
  assert.equal(sev?.lines[0]?.text, 'PASI 5.6 · DLQI 6/30');
});

test('patient summary line and one visit from its rows (DIG-134)', () => {
  assert.equal(
    severitySummaryLine({
      pasi: { value: 8.4, previous: 14.2, visitDate: '2026-12-01' },
      dlqi: { value: 6, previous: null, visitDate: '2026-12-01' },
    }),
    'PASI 8.4 (was 14.2) · DLQI 6 (moderate effect)',
  );
  assert.equal(
    severitySummaryLine({ pasi: null, dlqi: { value: 12, previous: 15, visitDate: '2026-12-01' } }),
    'DLQI 12 (very large effect, was 15)',
  );
  assert.equal(
    severitySummaryLine({ pasi: { value: 3, previous: null, visitDate: 'x' }, dlqi: null }),
    'PASI 3',
  );
  assert.deepEqual(
    severityFromRows([
      { section: 'pasi', key: 'lower_e', value: '2' },
      { section: 'pasi', key: 'lower_i', value: '2' },
      { section: 'pasi', key: 'lower_s', value: '2' },
      { section: 'pasi', key: 'lower_a', value: '2' },
      { section: 'dlqi', key: 'q1', value: '2' },
    ]),
    { pasi: 4.8, dlqi: null },
  );
});

test('dermatology only (DIG-134)', () => {
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].skinSeverity),
    ['dermatology'],
  );
});
