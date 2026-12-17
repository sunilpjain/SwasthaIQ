import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOGO, TAGLINE_LONG, TAGLINE_SHORT } from './brand';

test('DIG-136: the chosen taglines and the S.iQ mark', () => {
  assert.equal(TAGLINE_SHORT, 'Diagnose. Dictate. Prescribe.');
  assert.equal(TAGLINE_LONG, 'Smart care that knows your specialty.');
  // The S is a closed outline inside the 200 × 104 box.
  assert.match(LOGO.s, /^M[\d.]+ [\d.]+/);
  assert.match(LOGO.s, /Z$/);
  const nums = LOGO.s.match(/-?\d+(\.\d+)?/g)!.map(Number);
  assert.ok(
    nums.every((n) => n >= 0 && n <= LOGO.width),
    'S stays inside the box',
  );
});
