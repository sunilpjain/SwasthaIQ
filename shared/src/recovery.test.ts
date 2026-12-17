import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addLineTag,
  buildReview,
  diagnosisLine,
  lineSig,
  milestoneFor,
  milestoneState,
  planTitle,
  RECOVERY_TEMPLATES,
  recoveryLine,
  recoveryProgress,
  removeLineTag,
  romWarning,
  SIDE_TAGS,
  SPECIALTIES,
  SPECIALTY,
  sideLabel,
  tagLineEnd,
  taggedLines,
  tidyRom,
  weekAfter,
  type RecoveryPlan,
  type RxLineInput,
} from './index';

const typed = (value: string) => ({ value, source: 'typed' as const, confirmed: true });

test('a milestone is behind only after its due day passes unreached (DIG-124)', () => {
  const cases: [string, string | null, string, string][] = [
    // due, reachedOn, today → state
    ['2026-12-09', null, '2026-12-08', 'upcoming'],
    ['2026-12-09', null, '2026-12-09', 'upcoming'],
    ['2026-12-09', null, '2026-12-10', 'behind'],
    ['2026-12-09', '2026-12-20', '2026-12-30', 'reached'],
    ['2026-12-09', '2026-12-01', '2026-12-05', 'reached'],
  ];
  for (const [due, reached, today, want] of cases) {
    assert.equal(milestoneState(due, reached, today), want, `${due} ${reached} ${today}`);
  }
});

test('week after the operation: days 0–6 are week 1', () => {
  assert.equal(weekAfter('2026-12-02', '2026-12-02'), 1);
  assert.equal(weekAfter('2026-12-02', '2026-12-08'), 1);
  assert.equal(weekAfter('2026-12-02', '2026-12-09'), 2);
  assert.equal(weekAfter('2026-12-02', '2026-12-30'), 5);
  assert.equal(weekAfter('2026-12-02', '2026-11-30'), 1);
});

test('plan title from the side and template, or as typed for "other"', () => {
  assert.equal(planTitle('tkr', 'right'), 'Right TKR');
  assert.equal(planTitle('fracture', 'left'), 'Left fracture');
  assert.equal(planTitle('acl', null), 'ACL repair');
  assert.equal(planTitle('other', 'right', '  Right shoulder dislocation '), 'Right shoulder dislocation');
});

const plan: RecoveryPlan = {
  id: 'p1',
  patientId: 'x',
  doctorId: 'y',
  template: 'tkr',
  title: 'Right TKR',
  side: 'right',
  startDate: '2026-11-16',
  milestones: RECOVERY_TEMPLATES.tkr.milestones,
  closedOn: null,
};

test('progress: due dates, behind, on time and the summary line', () => {
  const p = recoveryProgress(
    plan,
    { tkr_walker: '2026-11-20', tkr_stairs: '2026-12-02' },
    { rom: '0–80', weightBearing: 'Partial' },
    '2026-12-17',
  );
  assert.equal(p.week, 5);
  assert.deepEqual(
    p.milestones.map((m) => [m.id, m.due, m.state]),
    [
      ['tkr_walker', '2026-11-23', 'reached'],
      ['tkr_stairs', '2026-11-30', 'reached'],
      ['tkr_stick', '2026-12-14', 'behind'],
      ['tkr_rom90', '2026-12-28', 'upcoming'],
      ['tkr_fwb', '2026-12-28', 'upcoming'],
      ['tkr_work', '2027-02-08', 'upcoming'],
    ],
  );
  assert.equal(p.onTime, 5);
  assert.equal(
    recoveryLine(p),
    'Week 5 after right TKR · 5 of 6 on time · ROM 0–80° · Partial weight-bearing',
  );
});

test('milestone ids are unique across templates, so a note can name them', () => {
  const ids = Object.values(RECOVERY_TEMPLATES).flatMap((t) => t.milestones.map((m) => m.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(milestoneFor('ms_thr_drive')?.label, 'Driving');
  assert.equal(milestoneFor('ms_nope'), null);
  assert.equal(milestoneFor('rom'), null);
});

test('range of movement: two angles, the first smaller, up to 180', () => {
  assert.equal(romWarning(''), null);
  assert.equal(romWarning('0-90'), null);
  assert.equal(romWarning('5 to 110°'), null);
  assert.equal(romWarning('90-0'), 'Check this range');
  assert.equal(romWarning('0-200'), 'Check this range');
  assert.equal(romWarning('ninety'), 'Use two angles, e.g. 0–90');
  assert.equal(tidyRom('0 - 80'), '0–80');
  assert.equal(tidyRom('5 to 110°'), '5–110');
  assert.equal(tidyRom('stiff'), 'stiff');
});

test('one side control: eye and body styles, and which specialties have them', () => {
  assert.deepEqual(SIDE_TAGS.body, ['Left', 'Right', 'Both']);
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].sides).map((s) => [s, SPECIALTY[s].sides]),
    [
      ['eye', 'eye'],
      ['orthopaedics', 'body'],
      ['pain', 'body'],
      ['urology', 'body'],
      ['dermatology', 'body'],
    ],
  );
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].recovery),
    ['orthopaedics'],
  );
  const text = addLineTag(addLineTag('TKR 2019', 'Right', SIDE_TAGS.body), 'Left', SIDE_TAGS.body);
  assert.equal(text, 'TKR 2019\nRight:\nLeft: ');
  assert.equal(addLineTag(text, 'Right', SIDE_TAGS.body), text);
  assert.deepEqual([...taggedLines('right: ACL repair', SIDE_TAGS.body)], ['Right']);
  assert.equal(tagLineEnd(text, 'Right', SIDE_TAGS.body), 'TKR 2019\nRight:'.length);
  assert.equal(sideLabel('both'), 'Both');
  assert.equal(sideLabel('OD'), 'OD');
  assert.equal(sideLabel(null), null);
});

test('the side shows on the diagnosis and Rx line, and recovery prints in the review', () => {
  assert.equal(
    diagnosisLine({
      kind: 'icd10',
      icd10Code: 'M17.1',
      label: 'Primary osteoarthritis of knee',
      side: 'right',
    }),
    'M17.1 Primary osteoarthritis of knee — Right · Co-morbidity · Final',
  );
  const gel = {
    id: 'l1',
    medicineId: null,
    route: null,
    medicineGeneric: 'diclofenac 1%',
    form: 'Gel',
    eye: null,
    side: 'left',
    dose: 'thin layer',
    frequency: '1-0-0-1',
    timing: null,
    duration: '2 weeks',
    taper: null,
    instructionsEn: null,
    instructionsLocal: null,
    instructionsLanguage: null,
  } satisfies RxLineInput;
  assert.match(lineSig(gel), /^thin layer · 1-0-0-1 · Left · 2 weeks/);
  const r = buildReview({
    specialty: 'orthopaedics',
    fields: {
      'recovery.plan': typed('p1'),
      'recovery.rom': typed('0-80'),
      'recovery.weight_bearing': typed('Partial'),
      'recovery.ms_tkr_walker': typed('2026-12-14'),
      'recovery.ms_tkr_stairs': typed(''),
    },
    diagnoses: [],
    investigations: [],
    followUp: null,
    knownAllergies: [],
    now: new Date('2026-12-14T06:30:00Z'),
  });
  assert.deepEqual(
    r.sections.find((s) => s.title === 'Recovery')?.lines.map((l) => l.text),
    ['ROM 0–80° · Partial weight-bearing', 'Reached: Walking with walker'],
  );
});

test('a second tap on a side chip takes the side off, keeping typed words', () => {
  const tags = SIDE_TAGS.body;
  const cases: [string, string, string][] = [
    ['Right: ', 'Right', ''],
    ['TKR 2019\nRight:\nLeft: ', 'Right', 'TKR 2019\nLeft: '],
    ['TKR 2019\nRight:\nLeft: ', 'Left', 'TKR 2019\nRight:'],
    ['Right: ACL repair 2021\nLeft: meniscus', 'Right', 'ACL repair 2021\nLeft: meniscus'],
    ['right : arthroscopy  ', 'Right', 'arthroscopy'],
    ['Both: knees injected', 'Right', 'Both: knees injected'],
    ['Appendicectomy 2010', 'Left', 'Appendicectomy 2010'],
  ];
  for (const [text, tag, want] of cases) {
    const got = removeLineTag(text, tag, tags);
    assert.equal(got, want, `${JSON.stringify(text)} − ${tag}`);
    assert.equal(taggedLines(got, tags).has(tag), false);
  }
});
