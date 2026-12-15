import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReview,
  IPSS_QUESTIONS,
  ipssChangeLine,
  ipssLine,
  ipssResult,
  ipssSeverity,
  ipssTotal,
  SPECIALTIES,
  SPECIALTY,
} from './index';

const answers = (...a: (number | string)[]) =>
  Object.fromEntries(
    IPSS_QUESTIONS.map((q, i) => [q.key, { value: a[i] === undefined ? '' : String(a[i]) }]),
  );

test('severity bands: mild 0–7, moderate 8–19, severe 20–35 (DIG-130)', () => {
  const table: [number, string][] = [
    [0, 'mild'],
    [7, 'mild'],
    [8, 'moderate'],
    [19, 'moderate'],
    [20, 'severe'],
    [35, 'severe'],
  ];
  for (const [total, band] of table) assert.equal(ipssSeverity(total), band, String(total));
});

test('total from all seven answers; a partly filled score is incomplete, not a total', () => {
  assert.deepEqual(ipssResult({ ...answers(3, 2, 2, 1, 3, 1, 2), 'ipss.qol': { value: '4' } }), {
    total: 14,
    severity: 'moderate',
    answered: 7,
    qol: 4,
    fromTotal: false,
  });
  assert.deepEqual(ipssResult(answers(5, 5, 5, 5, 5, 5, 5))?.total, 35);
  assert.deepEqual(ipssResult(answers(0, 0, 0, 0, 0, 0, 0))?.severity, 'mild');
  const partial = ipssResult(answers(3, 2, 2, 1, 3));
  assert.equal(partial?.total, null);
  assert.equal(partial?.answered, 5);
  assert.equal(ipssLine(answers(3, 2, 2, 1, 3)), 'IPSS incomplete (5 of 7)');
  // Out of range or text answers don't count.
  assert.equal(ipssResult(answers(6, 2, 2, 1, 3, 1, 2))?.total, null);
  assert.equal(ipssResult({}), null);
});

test('a dictated total counts only when no question was answered', () => {
  assert.equal(ipssTotal('14/35'), 14);
  assert.equal(ipssTotal('36'), null);
  assert.deepEqual(ipssResult({ 'ipss.total': { value: '21' } }), {
    total: 21,
    severity: 'severe',
    answered: 0,
    qol: null,
    fromTotal: true,
  });
  // Answers win over a said total; a partly answered form stays incomplete.
  assert.equal(ipssResult({ ...answers(1, 1, 1, 1, 1, 1, 1), 'ipss.total': { value: '21' } })?.total, 7);
  assert.equal(ipssResult({ ...answers(1, 1), 'ipss.total': { value: '21' } })?.total, null);
});

test('note, print and summary lines', () => {
  assert.equal(
    ipssLine({ ...answers(3, 2, 2, 1, 3, 1, 2), 'ipss.qol': { value: '4' } }),
    'IPSS 14/35 (moderate), QoL 4',
  );
  assert.equal(ipssChangeLine(14, 4, 21), 'IPSS 14 (moderate) · QoL 4 · was 21');
  assert.equal(ipssChangeLine(14, null, null), 'IPSS 14 (moderate)');
  assert.equal(ipssChangeLine(9, 2, 9), 'IPSS 9 (moderate) · QoL 2 · same as last visit');
  const review = buildReview({
    specialty: 'urology',
    fields: { ...answers(3, 2, 2, 1, 3, 1, 2), 'ipss.qol': { value: '4', source: 'typed', confirmed: true } },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-15T05:00:00Z'),
  } as unknown as Parameters<typeof buildReview>[0]);
  const section = review.sections.find((s) => s.title === 'IPSS');
  assert.deepEqual(
    section?.lines.map((l) => l.text),
    ['IPSS 14/35 (moderate), QoL 4'],
  );
});

test('only urology records the IPSS', () => {
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].ipss),
    ['urology'],
  );
});
