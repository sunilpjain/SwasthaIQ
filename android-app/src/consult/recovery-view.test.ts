import type { MilestoneProgress } from '@swasthyaiq/shared';
import { isoFromTyped, milestoneStatus, typedDate } from './recovery-view';

const m = (p: Partial<MilestoneProgress>): MilestoneProgress => ({
  id: 'tkr_rom90',
  label: 'Knee bend 0–90°',
  week: 6,
  due: '2027-01-13',
  reachedOn: null,
  state: 'upcoming',
  ...p,
});

describe('recovery card wording (DIG-124)', () => {
  it('formats a typed date and reads it back', () => {
    expect(typedDate('0212')).toBe('02/12');
    expect(typedDate('02122026')).toBe('02/12/2026');
    expect(typedDate('02/12/20261')).toBe('02/12/2026');
    expect(isoFromTyped('02/12/2026')).toBe('2026-12-02');
    expect(isoFromTyped('31/02/2026')).toBeNull();
    expect(isoFromTyped('02/12')).toBeNull();
  });

  it('says where each milestone stands; only "behind" is amber', () => {
    expect(milestoneStatus(m({}), true)).toEqual({ text: 'Reached at this visit', tone: 'done' });
    expect(milestoneStatus(m({ reachedOn: '2026-12-09', state: 'reached' }), false)).toEqual({
      text: 'Reached 9 Dec',
      tone: 'done',
    });
    expect(milestoneStatus(m({ state: 'behind' }), false)).toEqual({
      text: 'Behind · expected by week 6',
      tone: 'behind',
    });
    expect(milestoneStatus(m({}), false)).toEqual({ text: 'By week 6 · 13 Jan', tone: 'upcoming' });
  });
});
