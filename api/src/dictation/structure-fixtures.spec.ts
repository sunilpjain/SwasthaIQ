import { MEDICINES } from '../medicines/catalogue';
import answers from './structure-answers.json';
import { BENCHMARK_NOW, checkFixture } from './structure-check';
import { STRUCTURE_FIXTURES } from './structure-fixtures';
import { proposalsFromStructure } from './structure-map';
import type { StructuredNote } from './structure-prompt';

/**
 * DIG-59: the ten scripted dictations, replayed from the model's saved answers
 * (`pnpm --filter api structure-benchmark` refreshes them from Bedrock). Checks the mapping and
 * what each note must contain, without calling the model.
 */
const saved = answers as unknown as Record<string, StructuredNote>;

describe('scripted dictations (DIG-59)', () => {
  it('cover both specialties and all four languages', () => {
    expect(STRUCTURE_FIXTURES).toHaveLength(21);
    expect(new Set(STRUCTURE_FIXTURES.map((f) => f.language))).toEqual(new Set(['en', 'hi', 'mr', 'gu']));
    for (const s of ['gastro', 'eye'] as const) {
      expect(STRUCTURE_FIXTURES.filter((f) => f.specialty === s).length).toBeGreaterThanOrEqual(4);
    }
    // DIG-129: two each, one in English and one in an Indian language.
    for (const s of ['urology', 'dermatology'] as const) {
      expect(STRUCTURE_FIXTURES.filter((f) => f.specialty === s)).toHaveLength(2);
    }
    // DIG-127: one each for the five specialties added in Sprint 5.
    for (const s of ['general_medicine', 'paediatrics', 'orthopaedics', 'pain', 'gynaecology'] as const) {
      expect(STRUCTURE_FIXTURES.filter((f) => f.specialty === s)).toHaveLength(1);
    }
  });

  it.each(STRUCTURE_FIXTURES.map((f) => [f.id, f] as const))('%s', (id, f) => {
    const note = saved[id];
    expect(note).toBeDefined();
    const items = proposalsFromStructure(note!, f.specialty, MEDICINES, BENCHMARK_NOW);
    expect(checkFixture(f, items)).toEqual([]);
  });
});
