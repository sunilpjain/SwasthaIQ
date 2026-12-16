import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReview,
  FIELD,
  INVESTIGATION_CHIPS,
  PHOTO_TYPES,
  SPECIALTIES,
  SPECIALTY,
  specialtyInfo,
  specialtyOrDefault,
} from './index';

test('every specialty has a complete config', () => {
  for (const s of SPECIALTIES) {
    const c = SPECIALTY[s];
    for (const k of ['opd', 'short', 'full', 'promptName', 'tokenPrefix'] as const) {
      assert.ok(c[k].trim(), `${s}.${k} is empty`);
    }
    assert.ok(['gastro', 'eye', 'general'].includes(c.layout), `${s}.layout`);
    assert.ok(c.photoTypes.length > 0, `${s} has no photo types`);
    for (const p of c.photoTypes) assert.ok(PHOTO_TYPES.includes(p), `${s}: unknown photo type ${p}`);
    assert.ok(INVESTIGATION_CHIPS[s].length > 0, `${s} has no investigation chips`);
  }
});

test('token prefixes are single letters, unique, and not the added-patient or reviewer prefix', () => {
  const prefixes = SPECIALTIES.map((s) => SPECIALTY[s].tokenPrefix);
  for (const p of prefixes) assert.match(p, /^[A-Z]$/);
  assert.equal(new Set(prefixes).size, prefixes.length);
  assert.ok(!prefixes.includes('N'), 'N is for added patients (DIG-106)');
  assert.ok(!prefixes.includes('R'), 'R is for the Play reviewer patients');
});

test('only eye gets the eye layout; gastro keeps its own; the new five are general', () => {
  assert.equal(SPECIALTY.eye.layout, 'eye');
  assert.equal(SPECIALTY.gastro.layout, 'gastro');
  for (const s of ['general_medicine', 'paediatrics', 'orthopaedics', 'pain', 'gynaecology'] as const) {
    assert.equal(SPECIALTY[s].layout, 'general', s);
    assert.equal(SPECIALTY[s].icd10Group, null, s);
    assert.ok(!SPECIALTY[s].photoTypes.includes('fundus'), s);
  }
});

test('a missing or unknown specialty falls back to general medicine, never gastro', () => {
  assert.equal(specialtyOrDefault(null), 'general_medicine');
  assert.equal(specialtyOrDefault(undefined), 'general_medicine');
  assert.equal(specialtyOrDefault('dermatology'), 'general_medicine');
  assert.equal(specialtyOrDefault('eye'), 'eye');
  assert.equal(specialtyInfo(null).layout, 'general');
});

test('review: the general layout prints the systemic examination box; no eye sections', () => {
  const field = (value: string) => ({ value, source: 'typed' as const, confirmed: true });
  const r = buildReview({
    specialty: 'orthopaedics',
    fields: {
      [FIELD.generalExam]: field('NAD'),
      [FIELD.systemicExam]: field('Right knee: effusion, ROM 0–90°'),
    },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-14T06:30:00Z'),
  });
  const systemic = r.sections.find((s) => s.title === 'Systemic examination');
  assert.deepEqual(
    systemic?.lines.map((l) => l.text),
    ['Right knee: effusion, ROM 0–90°'],
  );
  assert.ok(!r.sections.some((s) => s.title === 'Vision & refraction'));
});
