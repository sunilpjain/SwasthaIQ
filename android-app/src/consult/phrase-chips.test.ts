import { togglePhrase } from './PhraseChips';

jest.mock('../pick-lists/PickChips', () => () => null);

describe('phrase chips toggle (DIG-86)', () => {
  it('adds once, and a second tap takes it back out', () => {
    let t = togglePhrase('Abdominal pain', 'Nausea');
    expect(t).toBe('Abdominal pain, nausea');
    t = togglePhrase(t, 'Nausea');
    expect(t).toBe('Abdominal pain');
  });
});
