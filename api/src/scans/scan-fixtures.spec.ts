import { MEDICINES } from '../medicines/catalogue';
import { BENCHMARK_NOW, checkFixture } from '../dictation/structure-check';
import { proposalsFromStructure } from '../dictation/structure-map';
import type { StructuredNote } from '../dictation/structure-prompt';
import answers from './scan-answers.json';
import { SCAN_FIXTURES } from './scan-fixtures';
import { scanNoteText, UNCLEAR_MARK } from './scan-text';

/**
 * DIG-64: the six synthetic scanned notes, replayed from the model's saved answers
 * (`pnpm --filter api structure-benchmark --scans` refreshes them from Bedrock). Checks the
 * structuring parser and the medicine-catalogue matching without calling the model.
 */
const saved = answers as unknown as Record<string, StructuredNote>;

describe('scanned notes (DIG-64)', () => {
  it('cover both specialties, several pages and unclear lines', () => {
    expect(SCAN_FIXTURES).toHaveLength(6);
    for (const s of ['gastro', 'eye'] as const) {
      expect(SCAN_FIXTURES.filter((f) => f.specialty === s)).toHaveLength(3);
    }
    expect(SCAN_FIXTURES.some((f) => new Set(f.lines.map((l) => l.page)).size > 1)).toBe(true);
    expect(SCAN_FIXTURES.some((f) => scanNoteText(f.lines).includes(UNCLEAR_MARK))).toBe(true);
  });

  it.each(SCAN_FIXTURES.map((f) => [f.id, f] as const))('%s', (id, f) => {
    const note = saved[id];
    expect(note).toBeDefined();
    const items = proposalsFromStructure(note!, f.specialty, MEDICINES, BENCHMARK_NOW);
    expect(checkFixture(f, items)).toEqual([]);
  });

  it('match prescribed drugs to the clinic catalogue, brands and OCR slips included', () => {
    const rx = SCAN_FIXTURES.flatMap((f) =>
      proposalsFromStructure(saved[f.id]!, f.specialty, MEDICINES, BENCHMARK_NOW).flatMap((i) =>
        i.payload?.kind === 'rx_line' ? [i.payload.line.medicineId] : [],
      ),
    );
    expect(rx.length).toBeGreaterThanOrEqual(9);
    // Every line found its catalogue entry: catalogue defaults fill what the page left out.
    for (const id of rx) expect(MEDICINES.map((m) => m.id)).toContain(id);
  });
});
