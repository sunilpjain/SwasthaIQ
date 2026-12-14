import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  eddFromLmp,
  gestation,
  gpla,
  gplaWarnings,
  pregnancyBanner,
  pregnancyEdd,
  pregnancyLine,
  pregnancyOn,
  SPECIALTIES,
  SPECIALTY,
  suggestedRisks,
  type Pregnancy,
} from './index';

test("EDD by Naegele's rule: LMP + 7 days − 3 months + 1 year (DIG-125)", () => {
  const cases: [string, string][] = [
    ['2026-06-10', '2027-03-17'],
    ['2026-01-01', '2026-10-08'],
    ['2026-03-25', '2027-01-01'], // + 7 days crosses into April
    ['2026-05-28', '2027-03-04'], // 4 Jun + 9 months
    ['2026-05-24', '2027-02-28'], // 31 May + 9 months → end of February
    ['2027-05-24', '2028-02-29'], // … in a leap year
    ['2026-12-28', '2027-10-04'],
  ];
  for (const [lmp, edd] of cases) assert.equal(eddFromLmp(lmp), edd, lmp);
});

test('adding months keeps the day, or the last day of a shorter month', () => {
  assert.equal(addMonths('2026-12-14', 6), '2027-06-14');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2027-08-31', 6), '2028-02-29');
  assert.equal(addMonths('2026-10-31', 1), '2026-11-30');
});

test('weeks + days: from the LMP, or from the scan EDD when there is one', () => {
  const cases: [string | null, string | null, string, string | null][] = [
    // lmp, scanEdd, today → "w d"
    ['2026-06-10', null, '2026-06-10', '0 w 0 d'],
    ['2026-06-10', null, '2026-06-16', '0 w 6 d'],
    ['2026-06-10', null, '2026-11-27', '24 w 2 d'],
    ['2026-06-10', null, '2026-06-01', null], // before the LMP
    [null, '2027-03-17', '2027-03-17', '40 w 0 d'],
    [null, '2027-03-17', '2026-11-27', '24 w 2 d'],
    ['2026-06-01', '2027-03-17', '2026-11-27', '24 w 2 d'], // the scan wins
  ];
  for (const [lmp, scanEdd, today, want] of cases) {
    const g = gestation({ lmp, scanEdd }, today);
    assert.equal(g ? `${g.weeks} w ${g.days} d` : null, want, `${lmp} ${scanEdd} ${today}`);
  }
  assert.equal(pregnancyEdd({ lmp: '2026-06-10', scanEdd: null }), '2027-03-17');
  assert.equal(pregnancyEdd({ lmp: '2026-06-10', scanEdd: '2027-03-20' }), '2027-03-20');
  assert.equal(pregnancyEdd({ lmp: null, scanEdd: null }), null);
});

const base: Pregnancy = {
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
  riskFlags: ['Previous caesarean', 'Other'],
  riskOther: 'Thyroid',
  outcome: null,
  endedOn: null,
  breastfeedingUntil: null,
};
const delivered: Pregnancy = {
  ...base,
  id: 'p0',
  lmp: '2025-03-01',
  outcome: 'delivered',
  endedOn: '2025-12-01',
  breastfeedingUntil: '2026-06-01',
};

test('pregnant or breastfeeding on a date: banner for every doctor and the print line', () => {
  const cases: [Pregnancy[], string, string | null][] = [
    [[base], '2026-11-27', 'Pregnant · 24 w 2 d'],
    [[base], '2026-06-01', null], // before this pregnancy
    [[delivered], '2026-01-10', 'Breastfeeding'],
    [[delivered], '2026-06-01', null], // breastfeeding ends that day
    [[delivered], '2025-11-30', 'Pregnant · 39 w 1 d'], // a reprint of a visit before the delivery
    [[{ ...base, outcome: 'miscarriage', endedOn: '2026-08-01' }], '2026-09-01', null],
    [[base, delivered], '2026-07-01', 'Pregnant · 3 w 0 d'], // pregnant again wins
  ];
  for (const [list, date, want] of cases)
    assert.equal(pregnancyBanner(pregnancyOn(list, date), date), want, date);
  assert.equal(
    pregnancyLine(pregnancyOn([base], '2026-11-27'), '2026-11-27'),
    'Pregnant · 24 w 2 d · EDD 17 Mar 2027 · G2 P1 L1 A0 · Risk: Previous caesarean, Thyroid',
  );
  assert.equal(
    pregnancyLine(pregnancyOn([delivered], '2026-01-10'), '2026-01-10'),
    'Breastfeeding · delivered 1 Dec 2025',
  );
});

test('count checks warn only, and a caesarean count offers the risk flag', () => {
  assert.equal(gpla(base), 'G2 P1 L1 A0');
  assert.deepEqual(gplaWarnings(base), []);
  assert.deepEqual(gplaWarnings({ ...base, para: 2 }), [
    'Para + abortions is more than gravida − 1',
    'Normal + caesarean deliveries differ from para',
  ]);
  assert.deepEqual(gplaWarnings({ ...base, gravida: 0, para: 0, caesareanDeliveries: 0 }), [
    'Gravida counts this pregnancy, so it is at least 1',
    'Para + abortions is more than gravida − 1',
  ]);
  assert.deepEqual(suggestedRisks({ caesareanDeliveries: 1, riskFlags: [] }), ['Previous caesarean']);
  assert.deepEqual(suggestedRisks({ caesareanDeliveries: 1, riskFlags: ['Previous caesarean'] }), []);
  assert.deepEqual(suggestedRisks({ caesareanDeliveries: 0, riskFlags: [] }), []);
});

test('only gynaecology has the full pregnancy card', () => {
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].pregnancyCard),
    ['gynaecology'],
  );
});
