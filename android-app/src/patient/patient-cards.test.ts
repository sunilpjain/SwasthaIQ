import type { PatientDetail } from '@swasthyaiq/shared';
import { patientCards } from './patient-cards';

const detail = (pain: PatientDetail['pain']): PatientDetail =>
  ({
    patient: {} as PatientDetail['patient'],
    conditions: [],
    visits: [],
    lastVisit: null,
    lastRx: null,
    currentMedicines: [],
    latestLabs: [],
    pendingTests: [],
    pain,
    recovery: null,
    pregnancy: null,
    growth: [],
    immunisations: [],
    development: [],
  }) as PatientDetail;

describe('patient summary cards: pain (DIG-123)', () => {
  it('shows the latest score and the change, for doctors who record pain', () => {
    const cards = patientCards(detail({ score: 4, visitDate: '2026-11-30', previous: 7 }), 0, null, {
      pain: true,
    });
    expect(cards.find((c) => c.id === 'pain')?.summary).toBe('Pain 4/10 (was 7)');
    expect(
      patientCards(detail(null), 0, null, { pain: true }).find((c) => c.id === 'pain')?.summary,
    ).toBeNull();
  });

  it('shows recovery for orthopaedics, amber when a milestone is behind (DIG-124)', () => {
    const recovery = {
      plan: {
        id: 'p1',
        patientId: 'x',
        doctorId: 'y',
        template: 'tkr',
        title: 'Right TKR',
        side: 'right',
        startDate: '2026-11-16',
        milestones: [],
        closedOn: null,
      },
      week: 5,
      milestones: [
        {
          id: 'a',
          label: 'Walking with walker',
          week: 1,
          due: '2026-11-23',
          reachedOn: '2026-11-20',
          state: 'reached',
        },
        {
          id: 'b',
          label: 'Walking with stick',
          week: 4,
          due: '2026-12-14',
          reachedOn: null,
          state: 'behind',
        },
      ],
      onTime: 1,
      rom: '0–80',
      weightBearing: null,
    } as PatientDetail['recovery'];
    const card = patientCards({ ...detail(null), recovery }, 0, null, { recovery: true }).find(
      (c) => c.id === 'recovery',
    );
    expect(card).toEqual({
      id: 'recovery',
      summary: 'Week 5 after right TKR · 1 of 2 on time · ROM 0–80°',
      attention: true,
    });
  });

  it('has no pain card for the other specialties', () => {
    const cards = patientCards(detail({ score: 4, visitDate: '2026-11-30', previous: null }), 0, null);
    expect(cards.some((c) => c.id === 'pain' || c.id === 'recovery')).toBe(false);
  });
});
