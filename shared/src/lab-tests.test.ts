import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAB_PANELS,
  LAB_TESTS,
  labTestByCode,
  matchLabTestName,
  normaliseLabName,
  OTHER_LAB_CODE,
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
