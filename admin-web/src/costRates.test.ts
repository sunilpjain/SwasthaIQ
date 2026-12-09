import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CostRate } from '@swasthyaiq/shared';
import { priceLabel, rateChanges } from './costRates';
import { formatCell } from './format';
import { presetRange } from './filters';

const rate = (id: CostRate['id'], price: number, currency: CostRate['currency'] = 'INR'): CostRate => ({
  id,
  label: id,
  per: 'page',
  currency,
  price,
  updatedAt: '2026-12-09T00:00:00Z',
  updatedBy: null,
});
const RATES = [rate('usd_inr', 85), rate('sarvam_stt', 0.49), rate('textract_page', 0.015, 'USD')];

describe('cost rates (DIG-77)', () => {
  it('sends only the prices that changed', () => {
    assert.deepEqual(rateChanges(RATES, { sarvam_stt: '0.5', usd_inr: '85' }), {
      update: { rates: [{ id: 'sarvam_stt', price: 0.5 }] },
      error: null,
    });
    assert.deepEqual(rateChanges(RATES, {}), { update: null, error: null });
  });

  it('refuses blanks, negatives and a zero dollar rate', () => {
    assert.match(rateChanges(RATES, { sarvam_stt: '' }).error ?? '', /enter a number/);
    assert.match(rateChanges(RATES, { sarvam_stt: '-1' }).error ?? '', /enter a number/);
    assert.match(rateChanges(RATES, { usd_inr: '0' }).error ?? '', /cannot be 0/);
  });

  it('labels prices and formats rupees', () => {
    assert.equal(priceLabel(RATES[2]!), 'US$ per page');
    assert.equal(formatCell('inr', 1234.5), '₹1,234.50');
    assert.equal(formatCell('inr', null), '—');
  });

  it('this month runs from the 1st (IST)', () => {
    assert.deepEqual(presetRange('month', new Date('2026-12-08T20:00:00Z')), {
      from: '2026-12-01',
      to: '2026-12-09',
    });
  });
});
