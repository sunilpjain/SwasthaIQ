import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scrubCrashText, stackFrames } from './index';

describe('crash reports carry no patient data (DIG-45)', () => {
  it('scrubs quoted text, e-mails and long numbers', () => {
    assert.equal(
      scrubCrashText(`Cannot read property 'Asha Patil' of undefined; phone 9876543210 a@b.in`),
      'Cannot read property "…" of undefined; phone # <email>',
    );
    assert.equal(scrubCrashText('x'.repeat(400)).length, 300);
  });

  it('keeps code locations from a stack', () => {
    const stack = 'TypeError: boom\n    at render (index.android.bundle:1:23456)\n    at "Rahul" (x:9)';
    assert.deepEqual(stackFrames(stack), ['render (index.android.bundle:1:23456)', '"…" (x:9)']);
    assert.deepEqual(stackFrames(undefined), []);
  });
});
