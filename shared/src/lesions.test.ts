import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BODY_SITE_LABEL,
  buildReview,
  DISTRIBUTIONS,
  emptyLesion,
  LESION_COLOURS,
  lesionIncomplete,
  lesionLine,
  lesionsValue,
  MORPHOLOGY,
  parseLesions,
  PHOTO_SIDE_LABEL,
  SPECIALTIES,
  SPECIALTY,
  type Lesion,
} from './index';

const psoriasis: Lesion = {
  morphology: ['Plaque', 'Scale'],
  colour: ['Erythematous'],
  distribution: ['Symmetrical', 'Extensor'],
  site: 'arm',
  side: 'both',
  size: '3',
  note: '',
};

test('chip words never repeat across groups, so a line reads back without labels (DIG-133)', () => {
  const words = [
    ...MORPHOLOGY,
    ...LESION_COLOURS,
    ...DISTRIBUTIONS,
    ...Object.values(BODY_SITE_LABEL),
    ...Object.values(PHOTO_SIDE_LABEL),
  ].map((w) => w.toLowerCase());
  assert.equal(new Set(words).size, words.length);
});

test('stored as one readable line per lesion, and read back', () => {
  const tinea: Lesion = {
    ...emptyLesion(),
    morphology: ['Plaque'],
    colour: ['Erythematous'],
    site: 'thigh',
    side: 'left',
    note: 'raised border · central clearing',
  };
  const value = lesionsValue([psoriasis, tinea]);
  assert.equal(
    value,
    'Plaque, Scale · Erythematous · Symmetrical, Extensor · Arm · Both · 3 cm\nPlaque · Erythematous · Thigh · Left · raised border central clearing',
  );
  assert.deepEqual(parseLesions(value), [psoriasis, { ...tinea, note: 'raised border central clearing' }]);
  // Words it can't place stay as the note; case doesn't matter.
  assert.deepEqual(parseLesions('papule · skin-coloured · face · umbilicated'), [
    {
      ...emptyLesion(),
      morphology: ['Papule'],
      colour: ['Skin-coloured'],
      site: 'face',
      note: 'umbilicated',
    },
  ]);
});

test('note and print wording', () => {
  const table: [Lesion, string | null][] = [
    [psoriasis, 'Erythematous scaly plaques, symmetrical, extensor · both arms · 3 cm'],
    [{ ...emptyLesion(), morphology: ['Vesicle'], site: 'hand', side: 'right' }, 'Vesicles · right hand'],
    [
      { ...emptyLesion(), morphology: ['Macule'], colour: ['Depigmented'], distribution: ['Localised'] },
      'Depigmented macules, localised',
    ],
    [{ ...emptyLesion(), morphology: ['Scale'], site: 'scalp' }, 'Scale · scalp'],
    [
      { ...emptyLesion(), morphology: ['Wheal'], distribution: ['Generalised'], site: 'foot', side: 'both' },
      'Wheals, generalised · both feet',
    ],
    [emptyLesion(), null],
  ];
  for (const [l, want] of table) assert.equal(lesionLine(l), want);
  assert.equal(lesionIncomplete(psoriasis), false);
  assert.equal(lesionIncomplete({ ...psoriasis, site: null }), true);
  const review = buildReview({
    specialty: 'dermatology',
    fields: { 'derm.lesions': { value: lesionsValue([psoriasis]), source: 'typed', confirmed: true } },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-15T05:00:00Z'),
  } as unknown as Parameters<typeof buildReview>[0]);
  assert.deepEqual(
    review.sections.find((s) => s.title === 'Lesions')?.lines.map((l) => l.text),
    ['Erythematous scaly plaques, symmetrical, extensor · both arms · 3 cm'],
  );
});

test('only dermatology describes lesions', () => {
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].lesions),
    ['dermatology'],
  );
});
