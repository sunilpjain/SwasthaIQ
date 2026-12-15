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
    ipss: null,
    skinSeverity: null,
    urology: null,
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

  it('shows the Urology card line, amber on a high PSA (DIG-131)', () => {
    const urology = {
      psa: { value: 4.2, date: '2026-11-28', previous: 3.1 },
      qmax: { value: 9, date: '2026-11-30' },
      pvr: { value: 120, date: '2026-11-30' },
      stones: { lines: ['Right · Lower ureter · 6 mm'], date: '2026-10-05' },
    };
    const card = patientCards({ ...detail(null), urology }, 0, null, { urology: true }).find(
      (c) => c.id === 'urology',
    );
    expect(card).toEqual({
      id: 'urology',
      summary: 'PSA 4.2 (was 3.1) · Qmax 9 ml/s · PVR 120 ml · Right lower ureteric stone 6 mm',
      attention: true,
    });
    expect(
      patientCards(detail(null), 0, null, { urology: true }).find((c) => c.id === 'urology')?.summary,
    ).toBeNull();
    expect(patientCards(detail(null), 0, null, { ipss: true }).some((c) => c.id === 'urology')).toBe(false);
  });

  it('shows the IPSS for urology, amber when severe (DIG-130)', () => {
    const d = { ...detail(null), ipss: { total: 14, qol: 4, visitDate: '2026-11-30', previous: 21 } };
    const card = patientCards(d, 0, null, { ipss: true }).find((c) => c.id === 'ipss');
    expect(card).toEqual({ id: 'ipss', summary: 'IPSS 14 (moderate) · QoL 4 · was 21', attention: false });
    const severe = { ...d, ipss: { total: 24, qol: 5, visitDate: '2026-11-30', previous: null } };
    expect(patientCards(severe, 0, null, { ipss: true }).find((c) => c.id === 'ipss')?.attention).toBe(true);
    expect(patientCards(d, 0, null, { pain: true }).some((c) => c.id === 'ipss')).toBe(false);
  });

  it('shows PASI and DLQI for dermatology (DIG-134)', () => {
    const d = {
      ...detail(null),
      skinSeverity: {
        pasi: { value: 8.4, previous: 14.2, visitDate: '2026-12-01' },
        dlqi: { value: 6, previous: null, visitDate: '2026-12-01' },
      },
    };
    expect(patientCards(d, 0, null, { skinSeverity: true }).find((c) => c.id === 'severity')).toEqual({
      id: 'severity',
      summary: 'PASI 8.4 (was 14.2) · DLQI 6 (moderate effect)',
      attention: false,
    });
    expect(
      patientCards(detail(null), 0, null, { skinSeverity: true }).find((c) => c.id === 'severity')?.summary,
    ).toBeNull();
    expect(patientCards(d, 0, null, { ipss: true }).some((c) => c.id === 'severity')).toBe(false);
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
