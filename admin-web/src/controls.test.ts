import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { OCR_ENGINE_SETTINGS } from '@swasthyaiq/shared';
import { loginActions, OCR_CHOICES } from './controls';

describe('admin controls (DIG-76)', () => {
  it('offers sign-out and turn off for a doctor who is on, turn on when off', () => {
    assert.deepEqual(
      loginActions({ role: 'doctor', enabled: true }).map((a) => a.id),
      ['sign-out', 'turn-off'],
    );
    assert.deepEqual(
      loginActions({ role: 'doctor', enabled: false }).map((a) => a.id),
      ['turn-on'],
    );
  });

  it('never offers actions on the admin login', () => {
    assert.deepEqual(loginActions({ role: 'admin', enabled: true }), []);
  });

  it('asks and reports in plain words', () => {
    const [signOut, off] = loginActions({ role: 'doctor', enabled: true });
    assert.equal(
      off!.confirm('Dr. Saiyam Shah'),
      "Turn off Dr. Saiyam Shah's login and sign their phones out?",
    );
    assert.match(signOut!.done('Dr. Saiyam Shah'), /signed out everywhere; the login stays on/);
  });

  it('describes every OCR setting', () => {
    for (const e of OCR_ENGINE_SETTINGS) assert.ok(OCR_CHOICES[e].label);
  });
});
