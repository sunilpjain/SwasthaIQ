import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newPatientProblems, normalisePhone } from './index';

test('normalisePhone keeps 10-digit Indian mobiles and drops +91 / 0 prefixes (DIG-106)', () => {
  const ok: [string, string][] = [
    ['98765 43210', '9876543210'],
    ['+91 98765-43210', '9876543210'],
    ['09876543210', '9876543210'],
    ['919876543210', '9876543210'],
    ['6000000000', '6000000000'],
  ];
  for (const [raw, want] of ok) assert.equal(normalisePhone(raw), want, raw);
  for (const raw of ['12345', '5876543210', '98765432101', 'abc'])
    assert.equal(normalisePhone(raw), null, raw);
});

test('newPatientProblems names each problem with the form (DIG-106)', () => {
  const ok = { fullName: 'Ravi Test', sex: 'M' as const, age: '42', phone: '' };
  assert.deepEqual(newPatientProblems(ok), {});
  assert.deepEqual(newPatientProblems({ ...ok, age: '0' }), {});
  assert.deepEqual(newPatientProblems({ fullName: ' x ', sex: null, age: '121', phone: '123' }), {
    fullName: 'Enter a name',
    sex: 'Choose a gender',
    age: 'Age 0–120 years',
    phone: '10-digit mobile number',
  });
});
