import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEV_DOMAINS,
  DEV_MILESTONES,
  devChecklist,
  developmentLine,
  developmentNoteLines,
  devMilestone,
  devRows,
  devState,
  parseDevMark,
  standingMarks,
  type DevelopmentEntry,
} from './index';

const walk = devMilestone('gm_walk')!; // usual 15, by 18

describe('development milestones (DIG-121)', () => {
  it('keeps every milestone well formed', () => {
    const ids = new Set<string>();
    for (const m of DEV_MILESTONES) {
      assert.match(m.id, /^[a-z0-9_]+$/);
      assert.ok(!ids.has(m.id), m.id);
      ids.add(m.id);
      assert.ok(m.usual > 0 && m.usual <= m.by && m.by <= 72, m.id);
    }
    for (const d of DEV_DOMAINS)
      assert.ok(
        DEV_MILESTONES.some((m) => m.domain === d),
        d,
      );
  });

  it('reads the note values', () => {
    assert.deepEqual(parseDevMark('yes'), { achieved: true, ageMonths: null });
    assert.deepEqual(parseDevMark(' Yes:14 '), { achieved: true, ageMonths: 14 });
    assert.deepEqual(parseDevMark('no'), { achieved: false });
    assert.equal(parseDevMark(''), null);
    assert.equal(parseDevMark('maybe'), null);
    assert.equal(parseDevMark('yes:abc'), null);
  });

  it('decides each state by a fixed table', () => {
    const yes = { achieved: true, ageMonths: 14 } as const;
    const no = { achieved: false } as const;
    const table: [number, typeof yes | typeof no | null, string][] = [
      [10, null, 'upcoming'],
      [14, no, 'upcoming'],
      [15, null, 'not-assessed'],
      [15, no, 'not-yet'],
      [17, no, 'not-yet'],
      [18, no, 'delay'],
      [30, no, 'delay'],
      [18, null, 'not-assessed'],
      [18, yes, 'achieved'],
      [10, yes, 'achieved'],
    ];
    for (const [age, mark, want] of table)
      assert.equal(devState(walk, age, mark), want, `${age} ${JSON.stringify(mark)}`);
  });

  it('keeps an achieved milestone with the child; otherwise the latest "not yet"', () => {
    const e = (milestoneId: string, value: string, visitDate: string): DevelopmentEntry => ({
      milestoneId,
      value,
      visitDate,
    });
    const marks = standingMarks('2025-01-10', [
      e('gm_walk', 'no', '2026-03-10'),
      e('gm_walk', 'yes', '2026-05-12'), // 16 months that day
      e('gm_walk', 'no', '2026-07-01'), // ignored: already achieved
      e('gm_run', 'yes:17', '2026-07-01'),
      e('gm_jump', 'no', '2026-07-01'),
      e('unknown', 'yes', '2026-07-01'),
      e('gm_hop', 'rubbish', '2026-07-01'),
    ]);
    assert.deepEqual(marks.get('gm_walk'), { achieved: true, ageMonths: 16 });
    assert.deepEqual(marks.get('gm_run'), { achieved: true, ageMonths: 17 });
    assert.deepEqual(marks.get('gm_jump'), { achieved: false });
    assert.equal(marks.has('unknown'), false);
    assert.equal(marks.has('gm_hop'), false);
  });

  it('builds the card line and the visit checklist', () => {
    const dob = '2025-01-10';
    const entries: DevelopmentEntry[] = [
      { milestoneId: 'ln_words', value: 'no', visitDate: '2026-05-12' },
      { milestoneId: 'gm_walk', value: 'yes', visitDate: '2026-05-12' },
    ];
    // 17 months: "1–2 words" (by 16) marked not yet → language delay.
    const rows = devRows(dob, entries, '2026-06-15');
    assert.equal(developmentLine(rows), 'Possible delay: language');
    assert.equal(developmentLine(devRows(dob, [entries[1]!], '2026-06-15')), 'On track');
    assert.equal(developmentLine(devRows(dob, [], '2026-06-15')), null);

    const list = devChecklist(rows, 17).map((r) => r.milestone.id);
    assert.ok(list.includes('ln_words'), 'delayed one is asked again');
    assert.ok(list.includes('gm_run'), 'usual 18 is within 2 months');
    assert.ok(!list.includes('gm_walk'), 'achieved is not asked again');
    assert.ok(!list.includes('gm_jump'), 'usual 24 is too far ahead');
    assert.ok(!list.includes('sp_smile'), 'by 3, long past and never marked: behind "Show earlier"');
    assert.ok(devChecklist(rows, 17, true).some((r) => r.milestone.id === 'sp_smile'));
  });

  it('writes the note lines', () => {
    assert.deepEqual(
      developmentNoteLines({ gm_walk: 'yes:14', gm_run: 'yes', ln_words: 'no', gm_jump: '' }),
      ['Achieved: Walks alone (14 m), Runs', 'Not yet: 1–2 words with meaning'],
    );
    assert.deepEqual(developmentNoteLines({}), []);
  });
});
