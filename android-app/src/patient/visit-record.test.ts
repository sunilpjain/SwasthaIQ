import type { Trend, VisitSummary } from '@swasthyaiq/shared';
import {
  amendmentLine,
  filterTimeline,
  refLine,
  timelineDoctors,
  trendBars,
  versionLine,
  visitTag,
} from './visit-record';

const v = (o: Partial<VisitSummary>): VisitSummary => ({
  id: 'v',
  patientId: 'p',
  doctorId: 'me',
  doctorName: 'Dr. Samradnyee Shah',
  doctorSpecialty: 'eye',
  visitDate: '2026-11-01',
  status: 'signed',
  version: 1,
  diagnosis: null,
  diagnosisCode: null,
  editedAt: null,
  isSeed: true,
  ...o,
});

describe('visit record and timeline (DIG-49)', () => {
  it('tags the other doctor’s visits with name and specialty', () => {
    expect(visitTag(v({}), 'me')).toBe('You');
    expect(
      visitTag(v({ doctorId: 'x', doctorName: 'Dr. Saiyam Shah', doctorSpecialty: 'gastro' }), 'me'),
    ).toBe('By Dr. Saiyam · Surgical gastro');
    expect(
      visitTag(v({ doctorId: 'x', doctorName: 'Dr. Asha Rao', doctorSpecialty: 'paediatrics' }), 'me'),
    ).toBe('By Dr. Asha · Paediatrics');
  });

  it('filters the timeline by doctor, newest first', () => {
    const list = [
      v({ id: 'a', visitDate: '2026-08-01' }),
      v({ id: 'b', visitDate: '2026-10-01', doctorId: 'x', doctorName: 'Dr. Saiyam Shah' }),
      v({ id: 'c', visitDate: '2026-11-01' }),
    ];
    expect(filterTimeline(list, null).map((x) => x.id)).toEqual(['c', 'b', 'a']);
    expect(filterTimeline(list, 'me').map((x) => x.id)).toEqual(['c', 'a']);
    expect(timelineDoctors(list, 'me')).toEqual([
      { id: 'me', label: 'You' },
      { id: 'x', label: 'Dr. Saiyam' },
    ]);
  });

  it('describes the version shown', () => {
    expect(versionLine({ status: 'signed', version: 1, latestVersion: 3 })).toBe(
      'Version 1 of 3 · earlier version, read-only',
    );
    expect(versionLine({ status: 'signed', version: 3, latestVersion: 3 })).toBe('Version 3 (latest)');
    expect(versionLine({ status: 'signed', version: 1, latestVersion: 1 })).toBe('Version 1');
    expect(versionLine({ status: 'draft', version: 1, latestVersion: 1 })).toBe('Draft — not signed');
    expect(
      amendmentLine(
        {
          version: 2,
          createdAt: '2026-11-28T10:00:00Z',
          amendedBy: 'me',
          amendedByName: 'x',
          reason: 'Same-day edit',
        },
        'me',
      ),
    ).toBe('v2 · 28 Nov 2026 · You · Same-day edit');
  });

  it('scales trend bars against the largest value and the range top', () => {
    const t: Trend = {
      code: 'ALT',
      name: 'ALT',
      unit: 'U/L',
      refRange: '7–56',
      points: [
        { date: '2026-07-08', value: 112, text: '112', flag: 'H', series: 'ALT', visitId: null },
        { date: '2026-09-16', value: 56, text: '56', flag: null, series: 'ALT', visitId: null },
        { date: '2026-10-01', value: null, text: 'pending', flag: null, series: 'ALT', visitId: null },
      ],
    };
    expect(trendBars(t).map((b) => [b.date, b.height, b.high])).toEqual([
      ['8 Jul', 1, true],
      ['16 Sep', 0.5, false],
      ['1 Oct', null, false],
    ]);
    expect(refLine(t)).toBe(0.5);
  });
});
