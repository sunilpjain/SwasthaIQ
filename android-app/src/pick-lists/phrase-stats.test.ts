import { dismiss, emptyStats, recordConsult, splitPhrases, suggestionsFor } from './phrase-stats';

const at = (n: number) => `2026-12-10T09:0${n}:00.000Z`;
const opts = (...l: string[]) => l.map((s) => ({ label: s, phrase: s }));

describe('"Add to my list" suggestions (DIG-107)', () => {
  it('splits note text into short phrases without numbers', () => {
    expect(
      splitPhrases(
        'Burning pain after meals, bloating. Pain for 3 months;\nOD: redness, x, ' + 'y'.repeat(61),
      ),
    ).toEqual(['Burning pain after meals', 'bloating', 'redness']);
  });

  it('offers a phrase once it is in 3 consults, once per consult, and not if already an option', () => {
    let s = emptyStats();
    s = recordConsult(s, 'v1', { complaints: ['Bloating, bloating, early satiety'] }, at(1));
    s = recordConsult(s, 'v1', { complaints: ['Early satiety'] }, at(2)); // the same visit again
    s = recordConsult(s, 'v2', { complaints: ['early satiety'] }, at(3));
    expect(suggestionsFor(s, 'complaints', [])).toEqual([]);
    s = recordConsult(s, 'v3', { complaints: ['Early satiety, Bloating'] }, at(4));
    expect(suggestionsFor(s, 'complaints', [])).toEqual(['Early satiety']);
    expect(suggestionsFor(s, 'complaints', opts('early satiety'))).toEqual([]);
    expect(suggestionsFor(s, 'procedures', [])).toEqual([]);
  });

  it('hides a suggestion after "Not now"', () => {
    let s = emptyStats();
    for (const v of ['a', 'b', 'c']) s = recordConsult(s, v, { rx_timing: ['at bedtime'] }, at(1));
    expect(suggestionsFor(s, 'rx_timing', [])).toEqual(['at bedtime']);
    s = dismiss(s, 'rx_timing', 'At bedtime');
    expect(suggestionsFor(s, 'rx_timing', [])).toEqual([]);
  });
});
