import type { QueueEntry } from '@swasthyaiq/shared';
import {
  counts,
  istDayLabel,
  istTime,
  waitDuration,
  matches,
  rowModel,
  syncLine,
  tapAction,
  visibleEntries,
} from './queue-view';

const ME = 'u-samradnyee';
const OTHER = 'u-saiyam';

function entry(o: Partial<QueueEntry> & { name: string; phone?: string; mine?: boolean }): QueueEntry {
  return {
    patient: {
      id: `p-${o.name}`,
      token: 'X',
      fullName: o.name,
      ageYears: 47,
      dateOfBirth: null,
      sex: 'M',
      guardianName: null,
      phone: o.phone ?? '90000 10001',
      primaryDoctorId: o.mine === false ? OTHER : ME,
      allergies: [],
      conditions: [],
    },
    reason: 'Glaucoma follow-up',
    status: 'waiting',
    inConsultWithUserId: null,
    inConsultWithName: null,
    doctorName: o.mine === false ? 'Dr. Saiyam Shah' : 'Dr. Samradnyee Shah',
    appointmentAt: '2026-11-21T04:00:00.000Z', // 09:30 IST
    checkedInAt: '2026-11-21T03:51:00.000Z', // 09:21 IST
    isMine: o.mine !== false,
    ...o,
  };
}

describe('queue view', () => {
  it('shows times in IST, whatever the phone’s time zone', () => {
    expect(istTime('2026-11-21T04:00:00.000Z')).toBe('9:30 am');
    expect(istTime('2026-11-21T04:30:00.000Z')).toBe('10:00 am');
    expect(istTime('2026-11-21T06:45:00.000Z')).toBe('12:15 pm');
    expect(istTime('2026-11-21T09:00:00.000Z')).toBe('2:30 pm');
    expect(istTime('2026-11-21T18:45:00.000Z')).toBe('12:15 am');
    expect(istDayLabel(new Date('2026-11-21T04:00:00Z'))).toBe('Sat 21 Nov');
    expect(istDayLabel(new Date('2026-11-21T19:00:00Z'))).toBe('Sun 22 Nov');
  });

  it('counts own and all patients, and filters', () => {
    const q = [entry({ name: 'A' }), entry({ name: 'B', mine: false }), entry({ name: 'C' })];
    expect(counts(q)).toEqual({ mine: 2, all: 3 });
    expect(visibleEntries(q, 'mine', '').map((e) => e.patient.fullName)).toEqual(['A', 'C']);
    expect(visibleEntries(q, 'all', '')).toHaveLength(3);
  });

  it('searches by any part of the name, or phone digits, across the whole queue', () => {
    const q = [
      entry({ name: 'Bhavesh Solanki', phone: '90000 10001' }),
      entry({ name: 'Rakesh Desai', phone: '90000 20002', mine: false }),
    ];
    expect(visibleEntries(q, 'mine', 'desai').map((e) => e.patient.fullName)).toEqual(['Rakesh Desai']);
    expect(visibleEntries(q, 'mine', '20002')).toHaveLength(1);
    expect(visibleEntries(q, 'mine', '9000020002')).toHaveLength(1);
    expect(matches(q[0]!, '00')).toBe(false); // too few digits to mean a phone search
    expect(visibleEntries(q, 'all', 'Mehul')).toEqual([]);
  });

  it('builds a row: appointment time first, check-in, status, no token', () => {
    const r = rowModel(entry({ name: 'Bhavesh Solanki', status: 'done' }), ME, 'mine');
    expect(r).toMatchObject({
      appointment: '9:30 am',
      title: 'Bhavesh Solanki · 47 M',
      statusLabel: 'Done',
      checkIn: 'Checked in 9:21 am',
      tag: null,
      highlighted: false,
    });
    expect(r.accessibilityLabel).not.toContain('X'); // the token is never shown
    expect(rowModel(entry({ name: 'A', status: 'not_arrived', checkedInAt: null }), ME, 'mine').checkIn).toBe(
      'Not checked in',
    );
  });

  it('shows how long a Waiting patient has waited since check-in, from the phone clock', () => {
    const now = new Date('2026-11-21T04:40:00.000Z'); // 10:10 am IST
    const r = rowModel(
      entry({ name: 'A', status: 'waiting', checkedInAt: '2026-11-21T04:22:00.000Z' }),
      ME,
      'mine',
      now,
    );
    expect(r.statusLabel).toBe('Waiting 18 min');
    expect(r.checkIn).toBe('in at 9:52 am');
    expect(r.accessibilityLabel).toContain('Waiting 18 min');
    // Only Waiting patients get a duration.
    const inConsult = rowModel(
      entry({ name: 'B', status: 'in_consult', inConsultWithUserId: ME }),
      ME,
      'mine',
      now,
    );
    expect(inConsult.statusLabel).toBe('In consult');
    expect(inConsult.checkIn).toBe('Checked in 9:21 am');
    expect(waitDuration('2026-11-21T04:39:30.000Z', now)).toBe('<1 min');
    expect(waitDuration('2026-11-21T03:35:00.000Z', now)).toBe('1 h 5 min');
    expect(waitDuration('2026-11-21T02:40:00.000Z', now)).toBe('2 h');
    expect(waitDuration('2026-11-21T05:00:00.000Z', now)).toBe('<1 min'); // phone clock behind: never negative
  });

  it('tags who has the patient open, and the booked doctor in the All view', () => {
    const withMe = rowModel(entry({ name: 'A', status: 'in_consult', inConsultWithUserId: ME }), ME, 'mine');
    expect(withMe).toMatchObject({ tag: 'With you', tagTone: 'mine', highlighted: true });
    const withOther = rowModel(
      entry({
        name: 'B',
        status: 'in_consult',
        inConsultWithUserId: OTHER,
        inConsultWithName: 'Dr. Saiyam Shah',
      }),
      ME,
      'mine',
    );
    expect(withOther).toMatchObject({ tag: 'With Dr. Saiyam Shah', tagTone: 'other', highlighted: false });
    expect(rowModel(entry({ name: 'C', mine: false }), ME, 'all').tag).toBe('Dr. Saiyam Shah');
    expect(rowModel(entry({ name: 'D' }), ME, 'all').tag).toBeNull();
  });

  it('describes the sync state', () => {
    expect(syncLine(true, '2026-11-21T05:12:00Z')).toBe('Online · synced 10:42 am · pull down to refresh');
    expect(syncLine(false, '2026-11-21T05:12:00Z')).toBe('Offline · showing the queue from 10:42 am');
    expect(syncLine(true, null)).toBe('Loading today’s queue…');
  });

  it('opens a consult only for own patients who are not Done (DIG-96)', () => {
    expect(tapAction(entry({ name: 'A', status: 'done' }))).toBe('view');
    expect(tapAction(entry({ name: 'B', status: 'not_arrived' }))).toBe('open');
    expect(tapAction(entry({ name: 'C', status: 'waiting', mine: false }))).toBe('view');
  });
});
