import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  asOptions,
  customFromList,
  effectivePickList,
  pickOptionProblem,
  type PickListCustom,
} from './index';

const DEFAULTS = asOptions(['Pain', 'Nausea', 'Vomiting']);
const custom = (o: Partial<PickListCustom>): PickListCustom => ({
  list: 'complaints',
  hidden: [],
  added: [],
  order: [],
  updatedAt: '2026-12-10T09:00:00.000Z',
  ...o,
});
const labels = (l: { label: string }[]) => l.map((o) => o.label);

describe('own tap-to-add lists (DIG-107)', () => {
  it('shows the built-ins when nothing changed', () => {
    assert.deepEqual(labels(effectivePickList(DEFAULTS, null)), ['Pain', 'Nausea', 'Vomiting']);
  });

  it('hides removed built-ins, adds own options, follows the order', () => {
    const c = custom({ hidden: ['nausea'], added: ['Bloating'], order: ['Bloating', 'Vomiting'] });
    assert.deepEqual(labels(effectivePickList(DEFAULTS, c)), ['Bloating', 'Vomiting', 'Pain']);
  });

  it('keeps a new built-in from a later release, after the doctor’s order', () => {
    const c = custom({ order: ['Vomiting', 'Pain', 'Nausea'] });
    const next = asOptions(['Pain', 'Nausea', 'Vomiting', 'Heartburn']);
    assert.deepEqual(labels(effectivePickList(next, c)), ['Vomiting', 'Pain', 'Nausea', 'Heartburn']);
  });

  it('turns an edited list back into a change, and round-trips', () => {
    const edited = [{ label: 'Bloating', phrase: 'Bloating' }, DEFAULTS[2]!, DEFAULTS[0]!];
    const c = customFromList('complaints', DEFAULTS, edited, 't');
    assert.deepEqual(c, {
      list: 'complaints',
      hidden: ['Nausea'],
      added: ['Bloating'],
      order: ['Bloating', 'Vomiting', 'Pain'],
      updatedAt: 't',
    });
    assert.deepEqual(effectivePickList(DEFAULTS, c), edited);
  });

  it('keeps the phrase of a built-in whose label differs', () => {
    const d = [{ label: 'RUQ', phrase: 'RUQ tenderness' }];
    assert.deepEqual(effectivePickList(d, custom({ added: ['Rebound'] })), [
      { label: 'RUQ', phrase: 'RUQ tenderness' },
      { label: 'Rebound', phrase: 'Rebound' },
    ]);
  });

  it('checks an option before it is added', () => {
    assert.equal(pickOptionProblem('  '), 'Type the option first');
    assert.equal(pickOptionProblem('x'.repeat(81)), 'At most 80 characters');
    assert.equal(pickOptionProblem('a\nb'), 'One line only');
    assert.equal(pickOptionProblem('pain', ['Pain']), 'That option is already in the list');
    assert.equal(pickOptionProblem('Bloating', ['Pain']), null);
  });
});
