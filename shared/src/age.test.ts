import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ageLabel,
  ageSex,
  ageSince,
  ageYearsFrom,
  dobFromTyped,
  dobProblem,
  istToday,
  newPatientProblems,
} from './index';

const TODAY = '2026-12-14';
const label = (dob: string | null, ageYears = 0) => ageLabel({ dateOfBirth: dob, ageYears }, TODAY);

test('age wording at the edges (DIG-116)', () => {
  const cases: [string, string][] = [
    ['2026-12-14', '0 d'], // born today
    ['2026-11-20', '24 d'],
    ['2026-11-14', '1 mo'],
    ['2026-03-01', '9 mo'],
    ['2025-01-15', '22 mo'],
    ['2024-12-15', '23 mo'], // one day short of 2 years
    ['2024-12-14', '2 y'], // 24 months
    ['2023-08-14', '3 y 4 mo'],
    ['2021-12-15', '4 y 11 mo'],
    ['2021-12-14', '5'], // 5 years: whole years from here
    ['1979-06-01', '47'],
  ];
  for (const [dob, want] of cases) assert.equal(label(dob), want, dob);
});

test('without a date of birth the age in years is shown as given', () => {
  assert.equal(label(null, 47), '47');
  assert.equal(ageSex({ dateOfBirth: null, ageYears: 47, sex: 'M' }, TODAY), '47 M');
  assert.equal(ageSex({ dateOfBirth: '2026-03-01', ageYears: 0, sex: 'F' }, TODAY), '9 mo F');
});

test('month counting handles month ends and leap days', () => {
  assert.deepEqual(ageSince('2026-01-31', '2026-02-28'), { months: 0, days: 28 });
  assert.deepEqual(ageSince('2026-01-31', '2026-03-01'), { months: 1, days: 1 });
  assert.equal(ageYearsFrom('2024-02-29', '2025-02-28'), 0);
  assert.equal(ageYearsFrom('2024-02-29', '2025-03-01'), 1);
  assert.deepEqual(ageSince('2027-01-01', TODAY), { months: 0, days: 0 }); // future: never negative
});

test('India date: 8 pm UTC is already the next day in India', () => {
  assert.equal(istToday(new Date('2026-12-14T20:00:00Z')), '2026-12-15');
  assert.equal(istToday(new Date('2026-12-14T18:00:00Z')), '2026-12-14');
});

test('typed dates and their checks', () => {
  assert.equal(dobFromTyped('1/3/2026'), '2026-03-01');
  assert.equal(dobFromTyped('01-03-2026'), '2026-03-01');
  assert.equal(dobFromTyped('30/02/2026'), null);
  assert.equal(dobFromTyped('2026-03-01'), null);
  assert.equal(dobProblem('2026-12-14', TODAY), null);
  assert.equal(dobProblem('2026-12-15', TODAY), 'is in the future');
  assert.equal(dobProblem('1906-12-14', TODAY), null);
  assert.equal(dobProblem('1906-12-13', TODAY), 'is more than 120 years ago');
  assert.equal(dobProblem('2026-13-01', TODAY), 'not a real date');
});

test('the add-patient form checks the date of birth instead of the age when one is given', () => {
  const base = { fullName: 'Baby Testshah', sex: 'F' as const, age: '', phone: '', today: TODAY };
  assert.deepEqual(newPatientProblems({ ...base, dob: '01/03/2026' }), {});
  assert.deepEqual(newPatientProblems({ ...base, dob: '1-3-26' }), { dob: 'Date as DD/MM/YYYY' });
  assert.deepEqual(newPatientProblems({ ...base, dob: '01/01/2027' }), {
    dob: 'Date of birth is in the future',
  });
  assert.deepEqual(newPatientProblems(base), { age: 'Age 0–120 years' });
});
