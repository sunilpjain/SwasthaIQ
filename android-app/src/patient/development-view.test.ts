import { devRows } from '@swasthyaiq/shared';
import { ageMonthsOn, developmentCard, devRowText } from './development-view';

describe('development card and checklist (DIG-121)', () => {
  const dob = '2025-01-10';
  const entries = [
    { milestoneId: 'gm_walk', value: 'yes:15', visitDate: '2026-05-12' },
    { milestoneId: 'ln_words', value: 'no', visitDate: '2026-05-12' },
  ];

  it('says possible delay by area, amber', () => {
    const card = developmentCard({ dateOfBirth: dob }, entries, '2026-06-15');
    expect(card.line).toBe('Possible delay: language');
    expect(card.delayed.map((r) => r.milestone.id)).toEqual(['ln_words']);
    expect(card.attention).toBe(true);
    expect(developmentCard({ dateOfBirth: null }, entries, '2026-06-15')).toEqual({
      line: null,
      delayed: [],
      attention: false,
    });
  });

  it('words each row', () => {
    const rows = devRows(dob, entries, '2026-06-15');
    const row = (id: string) => rows.find((r) => r.milestone.id === id)!;
    expect(devRowText(row('gm_walk'))).toEqual({
      text: 'Gross motor · usual 15 m, by 18 m · Achieved at 15 m',
      amber: false,
    });
    expect(devRowText(row('ln_words'))).toEqual({
      text: 'Language · usual 12 m, by 16 m · Possible delay',
      amber: true,
    });
    expect(devRowText(row('gm_hop')).text).toBe('Gross motor · usual 48 m, by 60 m · Coming up');
    expect(ageMonthsOn(dob, '2026-06-15')).toBe(17);
    expect(ageMonthsOn(null, '2026-06-15')).toBeNull();
  });
});
