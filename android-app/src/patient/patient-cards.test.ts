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
  }) as PatientDetail;

describe('patient summary cards: pain (DIG-123)', () => {
  it('shows the latest score and the change, for doctors who record pain', () => {
    const cards = patientCards(detail({ score: 4, visitDate: '2026-11-30', previous: 7 }), 0, null, true);
    expect(cards.find((c) => c.id === 'pain')?.summary).toBe('Pain 4/10 (was 7)');
    expect(patientCards(detail(null), 0, null, true).find((c) => c.id === 'pain')?.summary).toBeNull();
  });

  it('has no pain card for the other specialties', () => {
    const cards = patientCards(detail({ score: 4, visitDate: '2026-11-30', previous: null }), 0, null);
    expect(cards.some((c) => c.id === 'pain')).toBe(false);
  });
});
