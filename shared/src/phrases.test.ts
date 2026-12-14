import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appendPhrase, removePhrase } from './index';

describe('chip phrases: tap again to take back (DIG-86)', () => {
  it('removes a chip phrase from the start, middle or end', () => {
    const t = 'Abdominal pain, nausea, bloating';
    assert.equal(removePhrase(t, 'Abdominal pain'), 'Nausea, bloating');
    assert.equal(removePhrase(t, 'Nausea'), 'Abdominal pain, bloating');
    assert.equal(removePhrase(t, 'Bloating'), 'Abdominal pain, nausea');
    assert.equal(removePhrase('Pallor', 'Pallor'), '');
  });

  it('round-trips with appendPhrase', () => {
    let t = appendPhrase('', 'Conscious, oriented');
    t = appendPhrase(t, 'Pallor');
    assert.equal(t, 'Conscious, oriented, pallor');
    assert.equal(removePhrase(t, 'Pallor'), 'Conscious, oriented');
  });

  it('keeps a phrase written into a longer sentence, and other lines', () => {
    assert.equal(removePhrase('Abdominal pain after meals', 'Abdominal pain'), 'Abdominal pain after meals');
    assert.equal(removePhrase('Pain.\nNausea since morning', 'Pain'), 'Nausea since morning');
    assert.equal(removePhrase('Heartburn / acid reflux, pain', 'Heartburn / acid reflux'), 'Pain');
  });
});
