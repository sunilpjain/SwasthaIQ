import { doseRows, type ImmunisationRecord } from '@swasthyaiq/shared';
import { doseDetail, immunisationCard, sortedRows } from './immunisation-view';

const rec = (doseId: string, givenOn: string, o: Partial<ImmunisationRecord> = {}): ImmunisationRecord => ({
  id: doseId,
  patientId: 'p',
  doseId,
  givenOn,
  elsewhere: false,
  brand: null,
  batch: null,
  source: 'typed',
  visitId: null,
  locked: false,
  replaces: null,
  reason: null,
  removed: false,
  recordedBy: 'u',
  createdAt: '2026-01-01T00:00:00Z',
  ...o,
});

describe('immunisation card and screen (DIG-120)', () => {
  const child = { sex: 'F' as const, dateOfBirth: '2026-01-01' };

  it('summarises overdue and next due, amber when anything is overdue', () => {
    const card = immunisationCard(
      child,
      [rec('bcg', '2026-01-02'), rec('opv-0', '2026-01-02')],
      '2026-03-12',
    );
    expect(card.line).toBe('1 overdue · 12 due · next due 9 Apr 2026');
    expect(card.overdue.map((r) => r.dose.label)).toEqual(['Hep B-1 (birth dose)']);
    expect(card.attention).toBe(true);
    expect(immunisationCard({ sex: 'F', dateOfBirth: null }, [], '2026-03-12')).toEqual({
      line: null,
      overdue: [],
      attention: false,
    });
  });

  it('orders overdue, due, upcoming, given and words each dose', () => {
    const rows = sortedRows(
      doseRows(
        child,
        [rec('bcg', '2026-01-02', { elsewhere: true, brand: 'Brand X', batch: 'B1' })],
        '2026-03-12',
      ),
    );
    expect(rows[0]!.status).toBe('overdue');
    expect(rows.map((r) => r.status).indexOf('given')).toBeGreaterThan(
      rows.map((r) => r.status).indexOf('upcoming'),
    );
    const bcg = rows.find((r) => r.dose.id === 'bcg')!;
    expect(doseDetail(bcg)).toBe('Given 2 Jan 2026 (elsewhere, approx.) · Brand X · batch B1');
    expect(doseDetail(rows.find((r) => r.dose.id === 'mmr-1')!)).toBe('Due from 1 Oct 2026');
    expect(doseDetail(rows.find((r) => r.dose.id === 'hepb-1')!)).toBe('Overdue · from 1 Jan 2026');
  });
});
