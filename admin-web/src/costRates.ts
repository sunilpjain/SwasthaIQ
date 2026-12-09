import { COST_RATE_MAX, type CostRate, type CostRatesUpdate } from '@swasthyaiq/shared';

/** DIG-77: the rate editor's drafts are text; this turns the changed ones into a request. */
export function rateChanges(
  rates: CostRate[],
  drafts: Record<string, string>,
): { update: CostRatesUpdate | null; error: string | null } {
  const changes: CostRatesUpdate['rates'] = [];
  for (const r of rates) {
    const text = (drafts[r.id] ?? String(r.price)).trim();
    const price = Number(text);
    if (text === '' || !Number.isFinite(price) || price < 0 || price > COST_RATE_MAX)
      return {
        update: null,
        error: `${r.label}: enter a number from 0 to ${COST_RATE_MAX.toLocaleString('en-IN')}`,
      };
    if (r.id === 'usd_inr' && price === 0) return { update: null, error: 'The dollar rate cannot be 0' };
    if (price !== r.price) changes.push({ id: r.id, price });
  }
  return { update: changes.length ? { rates: changes } : null, error: null };
}

export function priceLabel(r: Pick<CostRate, 'currency' | 'per'>): string {
  return `${r.currency === 'USD' ? 'US$' : '₹'} per ${r.per}`;
}
