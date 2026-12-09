import { fixedShare, OPUS5_MODEL, priceGroup, priceUsage, type Rates, type UsageGroup } from './cost-pricing';

const RATES: Rates = {
  usd_inr: 85,
  sarvam_stt: 0.49,
  textract_page: 0.015,
  opus5_input: 5,
  opus5_output: 25,
  aws_fixed_month: 3200,
};
const g = (o: Partial<UsageGroup>): UsageGroup => ({
  day: '2026-01-15',
  eventType: 'llm.structure',
  model: OPUS5_MODEL,
  fromScan: false,
  calls: 1,
  units: 0,
  inputTokens: 0,
  outputTokens: 0,
  legacyCalls: 0,
  legacyCostInr: 0,
  ...o,
});

describe('cost pricing (DIG-77)', () => {
  it.each([
    ['Sarvam minutes', g({ eventType: 'stt.sarvam', units: 120, model: null }), 0.98],
    ['Textract pages', g({ eventType: 'ocr.textract', units: 4, model: 'textract' }), 5.1],
    ['Opus tokens', g({ inputTokens: 1_000_000, outputTokens: 0 }), 425],
    ['Opus output', g({ inputTokens: 0, outputTokens: 100_000 }), 212.5],
    ['legacy token total', g({ eventType: 'ai.scan_read', legacyCalls: 1, legacyCostInr: 1.5 }), 1.5],
  ])('%s', (_name, group, rupees) => {
    expect(priceGroup(group, RATES)).toBeCloseTo(rupees, 6);
  });

  it('has no price for an engine or model without a rate', () => {
    expect(priceGroup(g({ eventType: 'stt.transcribe', units: 60 }), RATES)).toBeNull();
    expect(priceGroup(g({ model: 'some-other-model', inputTokens: 1000 }), RATES)).toBeNull();
  });

  it('groups by item and engine, totals by day, lists what has no rate', () => {
    const s = priceUsage(
      [
        g({ eventType: 'stt.sarvam', units: 60, model: null }),
        g({ eventType: 'stt.sarvam', units: 60, model: null, day: '2026-01-16' }),
        g({ fromScan: true, inputTokens: 10_000 }),
        g({ eventType: 'stt.transcribe', units: 30 }),
      ],
      RATES,
    );
    expect(s.items.find((i) => i.engine === 'Sarvam')).toMatchObject({
      item: 'Speech to text',
      engine: 'Sarvam',
      calls: 2,
      quantity: 2,
      rupees: 0.98,
    });
    expect(s.items.find((i) => i.item === 'Scanned page → note')).toMatchObject({ rupees: 4.25 });
    expect(s.days).toEqual([
      { day: '2026-01-16', rupees: 0.49 },
      { day: '2026-01-15', rupees: 4.74 },
    ]);
    expect(s.aiRupees).toBe(5.23);
    expect(s.items[0]!.item).toBe('Scanned page → note');
    expect(s.unpriced).toEqual(['Speech to text: Amazon Transcribe']);
  });

  it('shares the fixed monthly cost out by day', () => {
    expect(fixedShare(3650, 1)).toBe(120);
    expect(fixedShare(3650, 365)).toBe(43800);
  });
});
