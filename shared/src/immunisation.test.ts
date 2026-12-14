import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ageDate,
  currentRecords,
  doseRows,
  IAP_SCHEDULE,
  immunisationLine,
  immunisationSummary,
  vaccinesDueLines,
  type DoseStatus,
  type ImmunisationRecord,
} from './index';

const DOB = '2026-01-01';
const girl = { sex: 'F' as const, dateOfBirth: DOB };
const boy = { sex: 'M' as const, dateOfBirth: DOB };

let n = 0;
const rec = (doseId: string, givenOn: string, o: Partial<ImmunisationRecord> = {}): ImmunisationRecord => ({
  id: `r${++n}`,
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
  createdAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`,
  ...o,
});

const status = (rows: ReturnType<typeof doseRows>, id: string): DoseStatus | undefined =>
  rows.find((r) => r.dose.id === id)?.status;

test('the schedule: ids are unique and each range runs forwards', () => {
  const ids = IAP_SCHEDULE.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const d of IAP_SCHEDULE) assert.ok(ageDate(DOB, d.from) <= ageDate(DOB, d.to), d.id);
  assert.equal(ageDate(DOB, [6, 'w']), '2026-02-12');
  assert.equal(ageDate(DOB, [9, 'm']), '2026-10-01');
  assert.equal(ageDate('2024-02-29', [1, 'y']), '2025-02-28');
});

test('given / due / overdue / upcoming by date, for one dose at each kind of age (DIG-120)', () => {
  // MMR-1 at 9 months (1 Oct 2026): overdue 4 weeks after the range ends (from 30 Oct).
  // TCV 6–9 months: due 1 Jul – 29 Oct, overdue after.
  // Rotavirus-3 at 14 weeks (optional): due, then "not needed" after the age, never overdue.
  const table: [string, string, DoseStatus][] = [
    ['2026-09-30', 'mmr-1', 'upcoming'],
    ['2026-10-01', 'mmr-1', 'due'],
    ['2026-10-29', 'mmr-1', 'due'],
    ['2026-10-30', 'mmr-1', 'overdue'],
    ['2026-06-30', 'tcv', 'upcoming'],
    ['2026-07-01', 'tcv', 'due'],
    ['2026-10-29', 'tcv', 'due'],
    ['2026-10-30', 'tcv', 'overdue'],
    ['2026-04-09', 'rota-3', 'due'],
    ['2026-04-10', 'rota-3', 'not-needed'],
    ['2026-01-01', 'bcg', 'due'],
    ['2026-01-30', 'bcg', 'overdue'],
  ];
  for (const [today, id, want] of table) {
    assert.equal(status(doseRows(girl, [], today), id), want, `${id} on ${today}`);
  }
  assert.equal(status(doseRows(girl, [rec('mmr-1', '2026-12-01')], '2027-01-01'), 'mmr-1'), 'given');
});

test('HPV-2 is for boys only, due 6 months after HPV-1', () => {
  const hpv1 = rec('hpv-1', '2035-03-01');
  assert.equal(status(doseRows(girl, [hpv1], '2036-01-01'), 'hpv-2'), undefined);
  const before = doseRows(boy, [], '2035-03-01');
  assert.equal(status(before, 'hpv-2'), 'upcoming');
  assert.equal(before.find((r) => r.dose.id === 'hpv-2')?.dueOn, null);
  const rows = doseRows(boy, [hpv1], '2035-08-31');
  assert.equal(rows.find((r) => r.dose.id === 'hpv-2')?.dueOn, '2035-09-01');
  assert.equal(status(rows, 'hpv-2'), 'upcoming');
  assert.equal(status(doseRows(boy, [hpv1], '2035-09-01'), 'hpv-2'), 'due');
  assert.equal(status(doseRows(boy, [hpv1], '2035-10-01'), 'hpv-2'), 'overdue');
  assert.equal(status(doseRows({ sex: 'O', dateOfBirth: DOB }, [hpv1], '2035-09-01'), 'hpv-2'), 'due');
});

test('corrections replace the record they correct; "removed" takes the dose back', () => {
  const first = rec('mmr-1', '2026-10-01', { locked: true, visitId: 'v1' });
  const fixed = rec('mmr-1', '2026-10-05', { replaces: first.id, reason: 'Wrong date' });
  assert.equal(currentRecords([first, fixed]).get('mmr-1')?.givenOn, '2026-10-05');
  const gone = rec('mmr-1', '2026-10-05', { replaces: fixed.id, removed: true, reason: 'Not given' });
  assert.equal(currentRecords([first, fixed, gone]).has('mmr-1'), false);
  assert.equal(status(doseRows(girl, [first, fixed, gone], '2026-12-01'), 'mmr-1'), 'overdue');
});

test('the card line and the print section', () => {
  const short = (d: string) => d;
  // At 10 weeks, nothing given: birth doses and 6-week doses overdue, 10-week doses due.
  const rows = doseRows(girl, [], '2026-03-12');
  const s = immunisationSummary(rows, '2026-03-12');
  assert.equal(s.overdue, 3); // BCG, OPV, Hep B-1 (birth + 4 weeks passed; 6-week doses still due)
  assert.equal(s.due, 12); // six 6-week doses and six 10-week doses
  assert.equal(s.nextDue, '2026-04-09'); // 14 weeks
  assert.equal(immunisationLine(s, short), '3 overdue · 12 due · next due 2026-04-09');
  assert.equal(immunisationLine({ overdue: 0, due: 0, nextDue: null }, short), 'Up to date');
  const lines = vaccinesDueLines(rows, short);
  assert.equal(lines[0], 'Overdue: BCG (from 2026-01-01)');
  assert.ok(lines.includes('Due: MMR-1 (from 2026-10-01)') === false);
  assert.ok(lines.includes('Due: IPV-2 (from 2026-03-12)'));
});
