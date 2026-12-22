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

test('only eye gets the eye layout; gastro keeps its own; the new seven are general', () => {
  assert.equal(SPECIALTY.eye.layout, 'eye');
  assert.equal(SPECIALTY.gastro.layout, 'gastro');
  const added = [
    'general_medicine',
    'paediatrics',
    'orthopaedics',
    'pain',
    'gynaecology',
    'urology',
    'dermatology',
  ] as const;
  for (const s of added) {
    assert.equal(SPECIALTY[s].layout, 'general', s);
    assert.equal(
      SPECIALTY[s].icd10Group,
      {
        general_medicine: 'medicine',
        paediatrics: 'child',
        orthopaedics: 'ortho',
        pain: 'pain',
        gynaecology: 'obgyn',
        urology: 'urology',
        dermatology: 'skin',
      }[s],
      s,
    );
    assert.ok(!SPECIALTY[s].photoTypes.includes('fundus'), s);
  }
});

test('a missing or unknown specialty falls back to general medicine, never gastro', () => {
  assert.equal(specialtyOrDefault(null), 'general_medicine');
  assert.equal(specialtyOrDefault(undefined), 'general_medicine');
  assert.equal(specialtyOrDefault('cardiology'), 'general_medicine');
  assert.equal(specialtyOrDefault('eye'), 'eye');
  assert.equal(specialtyInfo(null).layout, 'general');
});

test('review: a visit from before DIG-135 still prints its one examination box; no eye sections', () => {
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

test('DIG-135: local examination on its own; one labelled line per system, empty ones left out', () => {
  const field = (value: string) => ({ value, source: 'typed' as const, confirmed: true });
  const r = buildReview({
    specialty: 'general_medicine',
    fields: {
      [FIELD.localExam]: field('Left calf: tender, no swelling'),
      [FIELD.cvs]: field('S1 S2 normal'),
      [FIELD.rs]: field('Bilateral crepitations'),
      [FIELD.pa]: field(' '),
      [FIELD.systemicOther]: field('Pedal oedema +'),
    },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-17T06:30:00Z'),
  });
  const titles = r.sections.map((s) => s.title);
  assert.ok(titles.indexOf('Local examination') < titles.indexOf('Systemic examination'));
  assert.deepEqual(
    r.sections.find((s) => s.title === 'Local examination')?.lines.map((l) => l.text),
    ['Left calf: tender, no swelling'],
  );
  assert.deepEqual(
    r.sections.find((s) => s.title === 'Systemic examination')?.lines.map((l) => l.text),
    ['CVS: S1 S2 normal', 'RS: Bilateral crepitations', 'Other: Pedal oedema +'],
  );
});

test('DIG-135: gastro and eye print the same examination sections; the old gastro box still prints', () => {
  const field = (value: string) => ({ value, source: 'typed' as const, confirmed: true });
  const systemic = (specialty: 'gastro' | 'eye', fields: Record<string, ReturnType<typeof field>>) =>
    buildReview({
      specialty,
      fields,
      diagnoses: [],
      investigations: [],
      followUp: null,
      knownAllergies: [],
      now: new Date('2026-12-22T06:30:00Z'),
    })
      .sections.filter((s) => /^(Local|Systemic) examination$/.test(s.title))
      .map((s) => [s.title, ...s.lines.map((l) => l.text)]);
  assert.deepEqual(
    systemic('gastro', {
      [FIELD.localExam]: field('Perianal: fissure'),
      [FIELD.cvs]: field('NAD'),
      'gastro.per_abdomen': field('Soft'),
      [FIELD.systemicOther]: field('Spine normal'),
    }),
    [
      ['Local examination', 'Perianal: fissure'],
      ['Systemic examination', 'CVS: NAD', 'Per abdomen: Soft', 'Other: Spine normal'],
    ],
  );
  assert.deepEqual(systemic('gastro', { 'gastro.other_systems': field('CVS, RS, CNS: NAD') }), [
    ['Systemic examination', 'Other systems: CVS, RS, CNS: NAD'],
  ]);
  assert.deepEqual(systemic('eye', { [FIELD.rs]: field('Clear') }), [['Systemic examination', 'RS: Clear']]);
  assert.deepEqual(systemic('eye', {}), []);
});

test('DIG-128: urology and dermatology defaults', () => {
  assert.equal(SPECIALTY.urology.tokenPrefix, 'U');
  assert.equal(SPECIALTY.dermatology.tokenPrefix, 'D');
  assert.equal(SPECIALTY.urology.painScore, true);
  assert.equal(SPECIALTY.dermatology.painScore, false);
  for (const s of ['urology', 'dermatology'] as const) {
    assert.equal(SPECIALTY[s].sides, 'body', s);
    assert.equal(specialtyOrDefault(s), s);
    const c = SPECIALTY[s];
    assert.ok(!c.recovery && !c.pregnancyCard && !c.growth && !c.immunisation && !c.development, s);
  }
});
