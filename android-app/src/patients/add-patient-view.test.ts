import type { AddedPatient } from '@swasthyaiq/shared';
import { addedSubtitle, timeChoices, todayLine } from './add-patient-view';

const ist = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00+05:30`);

describe('add patient view (DIG-106)', () => {
  it('offers the next quarter hours, today only', () => {
    expect(timeChoices(ist('10:07'), 3)).toEqual(
      [ist('10:15'), ist('10:30'), ist('10:45')].map((d) => d.toISOString()),
    );
    expect(timeChoices(ist('23:20'), 6)).toEqual([ist('23:30'), ist('23:45')].map((d) => d.toISOString()));
    expect(timeChoices(ist('23:50'))).toEqual([]);
  });

  const a: AddedPatient = {
    patient: {
      id: 'p1',
      token: 'N3',
      fullName: 'Ravi Testpatel',
      ageYears: 47,
      sex: 'M',
      guardianName: null,
      phone: '9825011223',
      primaryDoctorId: 'd1',
      allergies: [],
      conditions: [],
    },
    addedAt: '2026-12-07T04:00:00.000Z',
    today: null,
  };

  it('shows token, age, gender and only the last 4 phone digits', () => {
    expect(addedSubtitle(a)).toBe('N3 · 47 M · ···1223');
    expect(addedSubtitle({ ...a, patient: { ...a.patient, phone: null, sex: 'O' } })).toBe('N3 · 47 O');
  });

  it('says when the patient is already in today’s queue', () => {
    expect(todayLine(a)).toBeNull();
    expect(
      todayLine({ ...a, today: { status: 'not_arrived', appointmentAt: ist('10:15').toISOString() } }),
    ).toBe('In today’s queue · Not arrived · 10:15 am');
  });
});
