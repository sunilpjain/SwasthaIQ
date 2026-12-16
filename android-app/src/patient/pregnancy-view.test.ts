import type { PatientDetail, Pregnancy } from '@swasthyaiq/shared';
import { patientCards, pregnancySummary } from './patient-cards';
import { datingPreview, emptyForm, formFrom, inputFrom } from './pregnancy-view';

const p: Pregnancy = {
  id: 'p1',
  patientId: 'x',
  lmp: '2026-06-10',
  scanEdd: null,
  edd: '2027-03-17',
  gravida: 2,
  para: 1,
  living: 1,
  abortions: 0,
  normalDeliveries: 0,
  caesareanDeliveries: 1,
  riskFlags: ['Anaemia'],
  riskOther: null,
  outcome: null,
  endedOn: null,
  breastfeedingUntil: null,
};

describe('pregnancy form (DIG-125)', () => {
  it('needs the LMP or a scan EDD, and whole-number counts', () => {
    expect(inputFrom(emptyForm())).toEqual({ problem: 'Enter the LMP or a scan EDD' });
    expect(inputFrom({ ...emptyForm(), lmp: '31/02/2026' })).toEqual({ problem: 'LMP as DD/MM/YYYY' });
    expect(inputFrom({ ...emptyForm(), lmp: '10/06/2026', para: 'x' })).toEqual({
      problem: 'Counts as whole numbers',
    });
    expect(inputFrom({ ...emptyForm(), lmp: '10/06/2026', gravida: '0' })).toEqual({
      problem: 'Gravida is at least 1 (this pregnancy)',
    });
    const ok = inputFrom({ ...emptyForm(), lmp: '10/06/2026', riskFlags: ['Twins'], riskOther: 'kept?' });
    expect(ok).toEqual({
      input: expect.objectContaining({ lmp: '2026-06-10', scanEdd: null, gravida: 1, riskOther: null }),
    });
  });

  it('round-trips a stored pregnancy through the form', () => {
    expect(inputFrom(formFrom(p))).toEqual({
      input: {
        lmp: '2026-06-10',
        scanEdd: null,
        gravida: 2,
        para: 1,
        living: 1,
        abortions: 0,
        normalDeliveries: 0,
        caesareanDeliveries: 1,
        riskFlags: ['Anaemia'],
        riskOther: null,
      },
    });
  });

  it('shows the EDD and weeks as the dates are typed', () => {
    expect(datingPreview({ lmp: '10/06', scanEdd: '' }, '2026-11-27')).toBeNull();
    expect(datingPreview({ lmp: '10/06/2026', scanEdd: '' }, '2026-11-27')).toBe(
      'EDD 17 Mar 2027 · 24 w 2 d today',
    );
    expect(datingPreview({ lmp: '10/06/2026', scanEdd: '20/03/2027' }, '2026-11-27')).toBe(
      'EDD 20 Mar 2027 · 23 w 6 d today (scan)',
    );
  });

  it('gives gynaecology a pregnancy card; other specialties only the banner', () => {
    const d = { pregnancy: { state: 'pregnant', pregnancy: p } } as unknown as PatientDetail;
    expect(pregnancySummary(d, '2026-11-27')).toBe(
      'Pregnant · 24 w 2 d · EDD 17 Mar 2027 · G2 P1 L1 A0 · Anaemia',
    );
    const feeding = {
      pregnancy: {
        state: 'breastfeeding',
        pregnancy: { ...p, outcome: 'delivered', endedOn: '2026-12-01', breastfeedingUntil: '2027-06-01' },
      },
    } as unknown as PatientDetail;
    expect(pregnancySummary(feeding, '2026-12-14')).toBe(
      'Breastfeeding · delivered 1 Dec 2026 · until 1 Jun 2027',
    );
    const full = {
      ...d,
      conditions: [],
      latestLabs: [],
      pendingTests: [],
      pain: null,
      recovery: null,
    } as unknown as PatientDetail;
    expect(patientCards(full, 0, null, { pregnancy: true }, '2026-11-27').map((c) => c.id)).toContain(
      'pregnancy',
    );
    expect(patientCards(full, 0, null, {}, '2026-11-27').map((c) => c.id)).not.toContain('pregnancy');
  });
});
