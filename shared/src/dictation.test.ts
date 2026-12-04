import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendTranscript, dictationLanguages, dictationText, formatAudioDuration } from './index';

test('dictationText joins segments in order, skipping empty ones (DIG-56)', () => {
  assert.equal(
    dictationText([{ text: ' Pain for 2 weeks. ' }, { text: '' }, { text: 'No fever.' }]),
    'Pain for 2 weeks. No fever.',
  );
});

test('appendTranscript adds a new paragraph only when the field has text', () => {
  const cases: [string, string, string][] = [
    ['', 'New text', 'New text'],
    ['Existing.', 'New text', 'Existing.\n\nNew text'],
    ['Existing.  \n', 'New text', 'Existing.\n\nNew text'],
    ['Existing.', '   ', 'Existing.'],
  ];
  for (const [current, t, want] of cases) assert.equal(appendTranscript(current, t), want);
});

test('formatAudioDuration', () => {
  const cases: [number, string][] = [
    [0, '0 s'],
    [42.4, '42 s'],
    [65, '1 min 05 s'],
    [600, '10 min 00 s'],
  ];
  for (const [s, want] of cases) assert.equal(formatAudioDuration(s), want);
});

test('dictationLanguages names each language once, in order of use', () => {
  assert.deepEqual(
    dictationLanguages([
      { language: 'mr-IN' },
      { language: null },
      { language: 'en-IN' },
      { language: 'mr-IN' },
      { language: 'ta-IN' },
    ]),
    ['Marathi', 'English', 'ta-IN'],
  );
});
