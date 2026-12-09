import {
  appVersionLabel,
  joinPcm,
  toggleArea,
  MAX_VOICE_CHUNKS,
  voiceClock,
  voiceSeconds,
} from './feedback-voice';

describe('feedback voice note (DIG-78)', () => {
  it('joins base64 chunks into one buffer', () => {
    expect(Array.from(joinPcm([btoa('\x01\x02'), btoa('\x03'), '']))).toEqual([1, 2, 3]);
  });

  it('counts 100 ms chunks up to 30 seconds', () => {
    expect(MAX_VOICE_CHUNKS).toBe(300);
    expect(voiceSeconds(73)).toBe(7.3);
    expect(voiceClock(73)).toBe('0:07 of 0:30');
  });

  it('labels the app version for the admin', () => {
    expect(appVersionLabel({ version: '0.1.0', env: 'dev', updateId: 'a1b2c3d4-e5f6' })).toBe(
      '0.1.0 · dev · a1b2c3d4',
    );
    expect(appVersionLabel({ version: null, env: 'demo', updateId: null })).toBe('? · demo · built-in');
  });

  it('toggles an area chip', () => {
    expect(toggleArea(['rx'], 'dictation')).toEqual(['rx', 'dictation']);
    expect(toggleArea(['rx', 'dictation'], 'rx')).toEqual(['dictation']);
  });
});
