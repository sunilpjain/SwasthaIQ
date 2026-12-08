import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  defaultFilters,
  istDay,
  matchingPreset,
  parseFilters,
  presetRange,
  rangeInstants,
  rangeLabel,
  withFilters,
} from './filters';

// 8 Dec 2026, 20:00 UTC = 9 Dec 01:30 IST: the IST day has already turned.
const NOW = new Date('2026-12-08T20:00:00Z');

describe('dashboard filters (DIG-74)', () => {
  it('works in IST days', () => {
    assert.equal(istDay(NOW), '2026-12-09');
    assert.equal(istDay(new Date('2026-12-08T18:29:00Z')), '2026-12-08');
  });

  it('defaults to the last 7 days, all doctors', () => {
    assert.deepEqual(defaultFilters(NOW), { from: '2026-12-03', to: '2026-12-09', doctor: null });
    assert.deepEqual(parseFilters('', NOW), defaultFilters(NOW));
  });

  it('reads a range and a doctor from the address', () => {
    assert.deepEqual(parseFilters('?from=2026-12-01&to=2026-12-05&doctor=Saiyam', NOW), {
      from: '2026-12-01',
      to: '2026-12-05',
      doctor: 'saiyam',
    });
  });

  it('repairs bad input instead of failing', () => {
    // not a real day → default; future → today; reversed → swapped; junk doctor → all doctors
    assert.equal(parseFilters('?from=2026-02-30', NOW).from, '2026-12-03');
    assert.equal(parseFilters('?to=2027-01-05', NOW).to, '2026-12-09');
    assert.deepEqual(parseFilters('?from=2026-12-07&to=2026-12-02', NOW), {
      from: '2026-12-02',
      to: '2026-12-07',
      doctor: null,
    });
    assert.equal(parseFilters('?doctor=%3Cscript%3E', NOW).doctor, null);
    assert.equal(parseFilters('?from=2020-01-01&to=2026-12-09', NOW).from, '2025-12-09');
  });

  it('writes the filters back and keeps other parameters', () => {
    const f = { from: '2026-12-01', to: '2026-12-07', doctor: 'samradnyee' };
    assert.equal(
      withFilters('?view=overview', f),
      '?view=overview&from=2026-12-01&to=2026-12-07&doctor=samradnyee',
    );
    assert.equal(withFilters('?doctor=saiyam', { ...f, doctor: null }), '?from=2026-12-01&to=2026-12-07');
    assert.deepEqual(parseFilters(withFilters('', f), NOW), f);
  });

  it('knows the presets', () => {
    assert.deepEqual(presetRange('today', NOW), { from: '2026-12-09', to: '2026-12-09' });
    assert.equal(matchingPreset(presetRange('30d', NOW), NOW), '30d');
    assert.equal(matchingPreset({ from: '2026-12-01', to: '2026-12-02' }, NOW), null);
  });

  it('turns the range into UTC instants for the API', () => {
    assert.deepEqual(rangeInstants({ from: '2026-12-01', to: '2026-12-07' }), {
      since: '2026-11-30T18:30:00.000Z',
      until: '2026-12-07T18:30:00.000Z',
    });
  });

  it('labels the range', () => {
    assert.equal(rangeLabel({ from: '2026-12-08', to: '2026-12-08' }), '8 Dec 2026');
    assert.equal(rangeLabel({ from: '2026-12-01', to: '2026-12-07' }), '1 Dec – 7 Dec 2026');
    assert.equal(rangeLabel({ from: '2025-12-30', to: '2026-01-02' }), '30 Dec 2025 – 2 Jan 2026');
  });
});
