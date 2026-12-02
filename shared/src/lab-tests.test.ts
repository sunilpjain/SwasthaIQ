import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  flagFromRange,
  isPositiveResult,
  LAB_PANELS,
  LAB_TESTS,
  labTestByCode,
  matchLabTestName,
  normaliseLabName,
  OTHER_LAB_CODE,
  parseRefRange,
  splitValueUnit,
} from './index';

test('the standard list has about 40 tests, unique codes, every panel used', () => {
  assert.ok(LAB_TESTS.length >= 38 && LAB_TESTS.length <= 45, `${LAB_TESTS.length} tests`);
  assert.equal(new Set(LAB_TESTS.map((t) => t.code)).size, LAB_TESTS.length);
  for (const p of LAB_PANELS)
    assert.ok(
      LAB_TESTS.some((t) => t.panel === p),
      p,
    );
});

test('codes already used by the seed data stay the same', () => {
  for (const code of ['ALT', 'AST', 'ALP', 'HB', 'HBA1C', 'AMYLASE', 'LIPASE'])
    assert.ok(labTestByCode(code), code);
});

test('no alias points at two different tests', () => {
  const seen = new Map<string, string>();
  for (const t of LAB_TESTS) {
    for (const n of [t.name, t.code, ...t.aliases]) {
      const key = normaliseLabName(n);
      const prev = seen.get(key);
      assert.ok(!prev || prev === t.code, `"${n}" is used by ${prev} and ${t.code}`);
      seen.set(key, t.code);
    }
  }
});

test('matchLabTestName maps printed names to codes and keeps unknown tests as OTHER', () => {
  assert.equal(matchLabTestName('SGPT (ALT)'), 'ALT');
  assert.equal(matchLabTestName('  s. bilirubin   TOTAL '), 'TBIL');
  assert.equal(matchLabTestName('Glycated Haemoglobin'), 'HBA1C');
  assert.equal(matchLabTestName('PCV'), 'HCT');
  assert.equal(matchLabTestName('A/G ratio'), OTHER_LAB_CODE);
});

test('lab parsing: positives inside longer values, units in values and ranges, count ranges', () => {
  for (const v of ['PRESENT TRACE', 'Positive', 'Trace', '++', '2+', 'Reactive'])
    assert.equal(isPositiveResult(v), true, v);
  for (const v of ['NEGATIVE', 'Non-reactive', 'Non reactive', 'Not detected', 'Nil', 'Absent', 'Not seen'])
    assert.equal(isPositiveResult(v), false, v);
  assert.deepEqual(splitValueUnit('1-2 /hpf'), { value: '1-2', unit: '/hpf' });
  assert.deepEqual(splitValueUnit('OCCASIONAL /hpf'), { value: 'OCCASIONAL', unit: '/hpf' });
  assert.deepEqual(splitValueUnit('30.0 ml'), { value: '30.0', unit: 'ml' });
  assert.deepEqual(splitValueUnit('PRESENT TRACE'), { value: 'PRESENT TRACE', unit: null });
  assert.deepEqual(parseRefRange('0-5/hpf'), { low: 0, high: 5 });
  assert.deepEqual(parseRefRange('70 - 100 mg/dL'), { low: 70, high: 100 });
  assert.equal(parseRefRange('Hyaline 0 - 1/lpf'), null);
  assert.equal(flagFromRange('8-10', '0-5'), 'H');
  assert.equal(flagFromRange('1-2', '0-5/hpf'), null);
  assert.equal(flagFromRange('6.0', '(4.6-8.0)'), null);
});
