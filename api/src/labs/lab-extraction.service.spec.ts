import type { UsageService } from '../usage/usage.service';
import { tokenCostInr } from '../usage/ai-cost';
import { LabExtractionService } from './lab-extraction.service';
import { LAB_MODEL, LabReadError, type LabReader } from './lab-reader';

describe('LabExtractionService (DIG-66)', () => {
  const reader: LabReader = {
    summarise: jest.fn(),
    read: jest.fn().mockResolvedValue({
      model: LAB_MODEL,
      inputTokens: 3000,
      outputTokens: 600,
      ms: 5200,
      raw: {
        lab_name: 'Tapi Pathology Lab',
        report_date: '2026-11-26',
        rows: [
          {
            page: 1,
            section: 'LFT',
            test: 'SGPT',
            value: '64',
            unit: 'U/L',
            ref_range: '0–45',
            flag: 'H',
            unclear: false,
          },
          {
            page: 1,
            section: 'LFT',
            test: 'Mystery enzyme',
            value: '3',
            unit: 'U/L',
            ref_range: null,
            flag: null,
            unclear: true,
          },
        ],
      },
    }),
  };

  it('returns normalised values and records the AI units with ids and numbers only', async () => {
    const record = jest.fn().mockResolvedValue(undefined);
    const service = new LabExtractionService(reader, { record } as unknown as UsageService);
    const out = await service.extract(
      { kind: 'images', pages: [{ data: Buffer.from('x'), mediaType: 'image/jpeg' }] },
      { userId: 'u1', reportId: 'r1' },
    );

    expect(out.labName).toBe('Tapi Pathology Lab');
    expect(out.values.map((v) => [v.code, v.flag])).toEqual([
      ['ALT', 'H'],
      ['OTHER', null],
    ]);
    expect(record).toHaveBeenCalledWith(
      'u1',
      'ai.lab_extract',
      {
        reportId: 'r1',
        model: LAB_MODEL,
        inputTokens: 3000,
        outputTokens: 600,
        pages: 1,
        values: 2,
        toReview: 1,
        ms: 5200,
      },
      { units: 3600, unitType: 'tokens', costInr: tokenCostInr(LAB_MODEL, 3000, 600) },
    );
    // Nothing from the report itself (names, values) goes into the usage event.
    expect(JSON.stringify(record.mock.calls[0])).not.toMatch(/SGPT|Mystery|Tapi|64/);
  });

  it('passes a read failure on and records nothing', async () => {
    const record = jest.fn();
    const failing: LabReader = {
      read: jest.fn().mockRejectedValue(new LabReadError('refusal')),
      summarise: jest.fn(),
    };
    const service = new LabExtractionService(failing, { record } as unknown as UsageService);
    await expect(
      service.extract({ kind: 'pdf', data: Buffer.from('x') }, { userId: null, reportId: 'r2' }),
    ).rejects.toThrow(LabReadError);
    expect(record).not.toHaveBeenCalled();
  });

  it('prices tokens in rupees', () => {
    // Opus 5 list price: $5 in / $25 out per million tokens, at ₹85 per dollar.
    expect(tokenCostInr(LAB_MODEL, 1_000_000, 0)).toBe(425);
    expect(tokenCostInr(LAB_MODEL, 3000, 600)).toBe(2.55);
    expect(tokenCostInr('unknown-model', 1000, 1000)).toBe(0);
  });
});
