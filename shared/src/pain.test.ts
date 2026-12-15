import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReview,
  PAIN_FIELD,
  painChangeLine,
  painLine,
  painScore,
  painScoreWarning,
  SPECIALTIES,
  SPECIALTY,
} from './index';

const typed = (value: string) => ({ value, source: 'typed' as const, confirmed: true });

test('pain score: whole numbers 0–10 only (DIG-123)', () => {
  const cases: [string, number | null][] = [
    ['0', 0],
    ['6', 6],
    [' 10 ', 10],
    ['6/10', 6],
    ['7 / 10', 7],
    ['11', null],
    ['6.5', null],
    ['-1', null],
    ['six', null],
    ['', null],
  ];
  for (const [text, want] of cases) assert.equal(painScore(text), want, text);
  assert.equal(painScoreWarning(''), null);
  assert.equal(painScoreWarning('12'), 'Pain score 0–10');
});

test('one pain line from the fields', () => {
  assert.equal(painLine({}), null);
  assert.equal(painLine({ [PAIN_FIELD.score]: typed('6') }), 'Pain 6/10');
  assert.equal(
    painLine({
      [PAIN_FIELD.score]: typed('6'),
      [PAIN_FIELD.side]: typed('Right'),
      [PAIN_FIELD.site]: typed('Knee, Hip'),
      [PAIN_FIELD.character]: typed('Aching'),
      [PAIN_FIELD.worseWith]: typed('Walking, Climbing stairs'),
    }),
    'Pain 6/10 · Right knee, hip · Aching · worse with walking, climbing stairs',
  );
  assert.equal(painLine({ [PAIN_FIELD.site]: typed('Lower back') }), 'Lower back');
});

test('the summary line shows the change since the last visit', () => {
  assert.equal(painChangeLine(4, 7), 'Pain 4/10 (was 7)');
  assert.equal(painChangeLine(4, null), 'Pain 4/10');
  assert.equal(painChangeLine(4, 4), 'Pain 4/10 (same as last visit)');
});

test('General Medicine, Orthopaedics, Pain Clinic and Urology record a pain score', () => {
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].painScore),
    ['general_medicine', 'orthopaedics', 'pain', 'urology'],
  );
});

test('the review prints pain on one line, whichever doctor recorded it', () => {
  const r = buildReview({
    specialty: 'pain',
    fields: { [PAIN_FIELD.score]: typed('8'), [PAIN_FIELD.site]: typed('Lower back') },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-14T06:30:00Z'),
  });
  assert.deepEqual(
    r.sections.find((s) => s.title === 'Pain')?.lines.map((l) => l.text),
    ['Pain 8/10 · Lower back'],
  );
});
