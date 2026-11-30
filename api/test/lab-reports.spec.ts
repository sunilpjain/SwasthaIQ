import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LAB_TESTS, matchLabTestName, OTHER_LAB_CODE } from '@swasthyaiq/shared';
import { SEED_PATIENTS, SEED_VISITS } from '../src/seed/seed-data';
import {
  buildAnswerKey,
  pageCount,
  reportFiles,
  SYNTHETIC_LAB_REPORTS as REPORTS,
} from './fixtures/lab-reports/reports';

/** DIG-68: the synthetic lab report set meets its acceptance criteria and stays in sync. */

const DIR = join(__dirname, 'fixtures', 'lab-reports');
const allValues = REPORTS.flatMap((r) => r.sections.flatMap((s) => s.values.map((v) => ({ r, s, v }))));

/** "0.3 - 1.2", "70–100", "< 200", "> 40" → bounds; anything else → null. */
function parseRange(ref: string): { low?: number; high?: number } | null {
  const between = /^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)$/.exec(ref);
  if (between) return { low: Number(between[1]), high: Number(between[2]) };
  const below = /^<\s*(\d+(?:\.\d+)?)$/.exec(ref);
  if (below) return { high: Number(below[1]) };
  const above = /^>\s*(\d+(?:\.\d+)?)$/.exec(ref);
  if (above) return { low: Number(above[1]) };
  return null;
}

describe('synthetic lab report set (DIG-68)', () => {
  it('has 10 reports in 3 layouts, as PDFs and photos', () => {
    expect(REPORTS).toHaveLength(10);
    expect(new Set(REPORTS.map((r) => r.id)).size).toBe(10);
    expect(new Set(REPORTS.map((r) => r.layout))).toEqual(new Set(['A', 'B', 'C']));
    expect(new Set(REPORTS.map((r) => r.format))).toEqual(new Set(['pdf', 'photo']));
    expect(REPORTS.some((r) => pageCount(r) > 1)).toBe(true);
  });

  it('covers every test in the standard list, plus tests outside it', () => {
    const covered = new Set(allValues.map(({ v }) => v.code));
    const missing = LAB_TESTS.filter((t) => !covered.has(t.code)).map((t) => t.code);
    expect(missing).toEqual([]);
    const known = new Set([...LAB_TESTS.map((t) => t.code), OTHER_LAB_CODE]);
    expect(allValues.filter(({ v }) => !known.has(v.code))).toEqual([]);
    expect(covered.has(OTHER_LAB_CODE)).toBe(true);
  });

  it('is for the seed patients, with matching name, age and sex', () => {
    for (const r of REPORTS) {
      const p = SEED_PATIENTS.find((x) => x.token === r.patientToken);
      expect(p).toBeDefined();
      expect([r.id, p?.fullName, p?.ageYears, p?.sex]).toEqual([r.id, r.patientName, r.ageYears, r.sex]);
      expect(p?.token.startsWith('R')).toBe(false);
    }
  });

  it('includes abnormal values: high and low flags in every layout, and abnormal qualitative results', () => {
    for (const r of REPORTS)
      expect([r.id, allValues.some((x) => x.r === r && (x.v.flag || x.v.abnormal))]).toEqual([r.id, true]);
    for (const layout of ['A', 'B', 'C']) {
      const flags = new Set(allValues.filter((x) => x.r.layout === layout).map((x) => x.v.flag));
      expect([layout, flags.has('H'), flags.has('L')]).toEqual([layout, true, true]);
    }
    expect(allValues.some(({ v }) => v.abnormal && !v.flag)).toBe(true);
  });

  it('flags agree with the printed reference range', () => {
    for (const { r, v } of allValues) {
      const range = parseRange(v.ref);
      if (!range || !/^\d+(\.\d+)?$/.test(v.value)) continue;
      const n = Number(v.value);
      const expected =
        range.high !== undefined && n > range.high
          ? 'H'
          : range.low !== undefined && n < range.low
            ? 'L'
            : undefined;
      expect([r.id, v.printedName, v.flag]).toEqual([r.id, v.printedName, expected]);
    }
  });

  it('repeats tests for trends: within the set and after the seed lab values', () => {
    const points = (token: string, code: string) =>
      allValues.filter(({ r, v }) => r.patientToken === token && v.code === code).length +
      SEED_VISITS.filter((sv) => sv.patient === token && sv.labs?.values.some((l) => l.code === code)).length;
    expect(points('G3', 'ALT')).toBeGreaterThanOrEqual(4);
    expect(points('G6', 'HBA1C')).toBeGreaterThanOrEqual(3);
    expect(points('E2', 'HBA1C')).toBeGreaterThanOrEqual(3);
    const g3Alt = allValues.filter(({ r, v }) => r.patientToken === 'G3' && v.code === 'ALT');
    expect(g3Alt.length).toBeGreaterThanOrEqual(2);
  });

  it('printed names map to their code by the standard list, except where the section decides', () => {
    for (const { r, v } of allValues) {
      const matched = matchLabTestName(v.printedName);
      if (v.needsContext)
        expect([r.id, v.printedName, matched === v.code]).toEqual([r.id, v.printedName, false]);
      else expect([r.id, v.printedName, matched]).toEqual([r.id, v.printedName, v.code]);
    }
  });

  it('answer-key.json and the rendered files are in sync with the definitions', () => {
    const onDisk: unknown = JSON.parse(readFileSync(join(DIR, 'answer-key.json'), 'utf8'));
    expect(onDisk).toEqual(buildAnswerKey());
    for (const r of REPORTS) {
      const files = reportFiles(r);
      for (const f of files) expect([f, existsSync(join(DIR, 'files', f))]).toEqual([f, true]);
      if (r.format === 'pdf') {
        const pdf = readFileSync(join(DIR, 'files', files[0] ?? '')).toString('latin1');
        expect([r.id, pdf.match(/\/Type \/Page\b/g)?.length]).toEqual([r.id, pageCount(r)]);
      } else {
        expect(files).toHaveLength(pageCount(r));
      }
    }
  });
});
