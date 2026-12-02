import { LAB_CONFIDENCE_REVIEW } from '@swasthyaiq/shared';
import {
  buildAnswerKey,
  SYNTHETIC_LAB_REPORTS,
  type SyntheticLabReport,
} from '../../test/fixtures/lab-reports/reports';
import { scoreReport } from '../../test/fixtures/lab-reports/score';
import {
  codeFor,
  isPositiveResult,
  normaliseLabRead,
  normaliseRow,
  parseLabNumber,
  parseRefRange,
  readPrintedFlag,
  type RawLabRead,
  type RawLabRow,
} from './lab-normalise';

/**
 * DIG-66 unit tests on the synthetic report set (DIG-68): given a faithful transcription of each
 * report (rows as printed, flags as each layout prints them), the deterministic step must give
 * exactly the answer key.
 */

/** What a perfect reading of the report returns. Layout C prints only "*" for out-of-range. */
function transcribe(r: SyntheticLabReport): RawLabRead {
  let page = 1;
  const rows: RawLabRow[] = [];
  for (const s of r.sections) {
    if (s.newPage) page += 1;
    for (const v of s.values) {
      const printedFlag = r.layout === 'C' ? (v.flag || v.abnormal ? '*' : null) : (v.flag ?? null);
      rows.push({
        page,
        section: s.heading,
        test: v.printedName,
        value: v.value,
        unit: v.unit || null,
        ref_range: v.ref || null,
        flag: printedFlag,
        unclear: false,
      });
    }
  }
  return { lab_name: `${r.layout} lab`, report_date: r.reportedAt.slice(0, 10), rows };
}

const row = (o: Partial<RawLabRow>): RawLabRow => ({
  page: 1,
  section: null,
  test: 'SGPT (ALT)',
  value: '40',
  unit: 'U/L',
  ref_range: '7 - 56',
  flag: null,
  unclear: false,
  ...o,
});

describe('lab normalising on the synthetic report set', () => {
  const key = buildAnswerKey();

  it.each(SYNTHETIC_LAB_REPORTS.map((r) => [r.id, r] as const))('%s matches the answer key', (_id, r) => {
    const expected = key.find((k) => k.id === r.id);
    if (!expected) throw new Error('missing answer key');
    const out = normaliseLabRead(transcribe(r));
    const score = scoreReport({ ...expected, labName: `${r.layout} lab` }, out);
    expect(score.missing).toEqual([]);
    expect(score.extra).toEqual([]);
    expect(score.misses).toEqual([]);
    expect(score.reportDate).toBe(true);
    // Codes, numbers, pages and sections too.
    expect(out.values.map((v) => [v.code, v.valueNum, v.page, v.section])).toEqual(
      expected.values.map((v) => [v.code, v.valueNum, v.page, v.section]),
    );
  });

  it('is confident about listed tests and flags tests outside the list for review', () => {
    const all = SYNTHETIC_LAB_REPORTS.flatMap((r) => normaliseLabRead(transcribe(r)).values);
    const known = all.filter((v) => v.code !== 'OTHER');
    expect(known.filter((v) => v.confidence < LAB_CONFIDENCE_REVIEW)).toEqual([]);
    expect(all.filter((v) => v.code === 'OTHER').every((v) => v.confidence < LAB_CONFIDENCE_REVIEW)).toBe(
      true,
    );
  });
});

describe('lab normalising rules', () => {
  it('reads numbers, including Indian thousands separators', () => {
    expect(parseLabNumber('81')).toBe(81);
    expect(parseLabNumber('7,800')).toBe(7800);
    expect(parseLabNumber('1,20,000')).toBe(120000);
    expect(parseLabNumber('0.21')).toBe(0.21);
    for (const v of ['2-4', 'Nil', '< 0.5', '12.']) expect(parseLabNumber(v)).toBeNull();
  });

  it('reads reference ranges as labs print them', () => {
    expect(parseRefRange('0.3 - 1.2')).toEqual({ low: 0.3, high: 1.2 });
    expect(parseRefRange('70–100')).toEqual({ low: 70, high: 100 });
    expect(parseRefRange('[13.0-17.0]')).toEqual({ low: 13, high: 17 });
    expect(parseRefRange('11 to 14')).toEqual({ low: 11, high: 14 });
    expect(parseRefRange('7 56')).toEqual({ low: 7, high: 56 });
    expect(parseRefRange('< 200')).toEqual({ high: 200 });
    expect(parseRefRange('Up to 40')).toEqual({ high: 40 });
    expect(parseRefRange('> 40')).toEqual({ low: 40 });
    expect(parseRefRange('≥ 40')).toEqual({ low: 40 });
    expect(parseRefRange('Non-reactive')).toBeNull();
    expect(parseRefRange(null)).toBeNull();
  });

  it('reads printed flags', () => {
    expect(['H', 'High', '↑', 'hi'].map(readPrintedFlag)).toEqual(['H', 'H', 'H', 'H']);
    expect(['L', 'low', '↓'].map(readPrintedFlag)).toEqual(['L', 'L', 'L']);
    expect(readPrintedFlag('*')).toBe('mark');
    expect(readPrintedFlag(' ')).toBeNull();
  });

  it('knows positive qualitative results', () => {
    for (const v of ['Positive', 'REACTIVE', 'Trace', '++', '2+', 'Present'])
      expect(isPositiveResult(v)).toBe(true);
    for (const v of ['Negative', 'Non-reactive', 'Non reactive', 'Nil', 'Absent'])
      expect(isPositiveResult(v)).toBe(false);
  });

  it('matches names, using the section where the name alone is ambiguous', () => {
    expect(codeFor('Albumin', 'LIVER FUNCTION TEST')).toBe('ALB');
    expect(codeFor('Albumin', 'URINE ROUTINE')).toBe('U_PROTEIN');
    expect(codeFor('Hemoglobin (Hb)', null)).toBe('HB');
    expect(codeFor('Bilirubin (Total)', null)).toBe('TBIL');
    expect(codeFor('Bilirubin (Indirect)', null)).toBe('OTHER');
    expect(codeFor('Some new test', null)).toBe('OTHER');
  });

  it('works out H/L from the range when only * is printed, and from the range when nothing is printed', () => {
    expect(normaliseRow(row({ value: '94', flag: '*' }))).toMatchObject({ flag: 'H', abnormal: true });
    expect(normaliseRow(row({ value: '3', flag: '*' }))).toMatchObject({ flag: 'L', abnormal: true });
    const unflagged = normaliseRow(row({ value: '94', flag: null }));
    expect(unflagged).toMatchObject({ flag: 'H', abnormal: true, checks: ['flag_from_range'] });
    expect(unflagged.confidence).toBeGreaterThanOrEqual(LAB_CONFIDENCE_REVIEW);
  });

  it('lowers confidence when the parts disagree or were hard to read', () => {
    const mismatch = normaliseRow(row({ value: '40', flag: 'H' }));
    expect(mismatch).toMatchObject({ flag: 'H', checks: ['flag_range_mismatch'] });
    expect(mismatch.confidence).toBeLessThan(LAB_CONFIDENCE_REVIEW);

    const starNoRange = normaliseRow(row({ value: '94', flag: '*', ref_range: null }));
    expect(starNoRange).toMatchObject({ flag: null, abnormal: true });
    expect(starNoRange.checks).toEqual(expect.arrayContaining(['flag_direction_unknown', 'range_missing']));

    expect(normaliseRow(row({ unclear: true })).confidence).toBeLessThan(LAB_CONFIDENCE_REVIEW);
    expect(normaliseRow(row({ value: 'see note' })).checks).toContain('value_not_numeric');
    expect(normaliseRow(row({ unit: 'IU/L' })).checks).toContain('unit_unusual');
    expect(normaliseRow(row({ test: 'Serum zinc' }))).toMatchObject({
      code: 'OTHER',
      checks: ['unknown_test'],
    });
  });

  it('keeps qualitative results as words and marks positives abnormal', () => {
    const fobt = normaliseRow(
      row({ test: 'Occult Blood', value: 'Positive', unit: null, ref_range: 'Negative', section: 'STOOL' }),
    );
    expect(fobt).toMatchObject({ code: 'FOBT', valueNum: null, flag: null, abnormal: true, checks: [] });
    const hbsag = normaliseRow(
      row({ test: 'HBsAg', value: 'Non-reactive', unit: null, ref_range: 'Non-reactive' }),
    );
    expect(hbsag).toMatchObject({ code: 'HBSAG', abnormal: false, checks: [] });
  });

  it('names rows that print only a part of a test after their section (2 Dec feedback)', () => {
    const ana = (test: string, value: string) =>
      normaliseRow(row({ test, value, unit: null, ref_range: null, section: 'ANA BY IFA' }));
    expect(ana('Result', 'Positive')).toMatchObject({
      printedName: 'ANA BY IFA – Result',
      code: 'OTHER',
      abnormal: true,
    });
    expect(ana('Pattern', 'Speckled').printedName).toBe('ANA BY IFA – Pattern');
    expect(ana('Titre:', '1:320').printedName).toBe('ANA BY IFA – Titre:');
    // A real test name is left alone, and with no section there is nothing to add.
    expect(ana('ANA Titre', '1:320').printedName).toBe('ANA Titre');
    expect(normaliseRow(row({ test: 'Result', section: null })).printedName).toBe('Result');
    // "Result" under a section that is one known test is that test.
    expect(
      normaliseRow(
        row({
          test: 'Result',
          value: '7.6',
          unit: '%',
          ref_range: '4.0-5.6',
          section: 'Glycated Haemoglobin',
        }),
      ),
    ).toMatchObject({ code: 'HBA1C', printedName: 'Glycated Haemoglobin – Result', flag: 'H' });
  });

  it('reads a hospital urine report: heading path, units in values, trace, pending tests (2 Dec)', () => {
    const CHEM = 'ROUTINE URINE ANALYSIS - CHEMICAL EXAMINATION';
    const MICRO = 'ROUTINE URINE ANALYSIS - MICROSCOPIC EXAMINATION';
    const r = (test: string, value: string, ref: string | null, section: string) =>
      row({ test, value, unit: null, ref_range: ref, section });
    const out = normaliseLabRead({
      lab_name: 'City Hospital',
      report_date: '2026-09-15',
      rows: [
        r('Volume', '25.0 ml', null, 'ROUTINE URINE ANALYSIS - PHYSICAL EXAMINATION'),
        r('Glucose', 'NEGATIVE', 'Negative', CHEM),
        r('Protein/Albumin', 'NEGATIVE', 'Negative', CHEM),
        r('Blood', 'PRESENT TRACE', 'Negative', CHEM),
        r('WBC/Pus Cells', '1-2 /hpf', '0-5/hpf', MICRO),
        r('Red Blood Cells', 'OCCASIONAL /hpf', '0-2/hpf', MICRO),
        r('Urine Culture', 'In-Progress', null, 'REPORTS SUMMARY'),
      ],
    });
    expect(out.values.map((v) => [v.code, v.printedName, v.value, v.unit, v.flag, v.abnormal])).toEqual([
      ['OTHER', 'Volume', '25.0', 'ml', null, false],
      ['U_GLUCOSE', 'Glucose', 'NEGATIVE', null, null, false],
      ['U_PROTEIN', 'Protein/Albumin', 'NEGATIVE', null, null, false],
      ['OTHER', 'Blood', 'PRESENT TRACE', null, null, true],
      ['U_PUS', 'WBC/Pus Cells', '1-2', '/hpf', null, false],
      ['OTHER', 'Red Blood Cells', 'OCCASIONAL', '/hpf', null, false],
    ]);
    // A count above the range is high.
    expect(normaliseRow(r('WBC/Pus Cells', '8-10 /hpf', '0-5/hpf', MICRO))).toMatchObject({
      value: '8-10',
      flag: 'H',
      abnormal: true,
    });
    // Without urine in the heading, "Glucose" is not urine sugar.
    expect(codeFor('Glucose', 'CHEMICAL EXAMINATION')).toBe('OTHER');
  });

  it('trims text longer than the line limits, so an unedited line always confirms', () => {
    const long = normaliseRow(
      row({
        test: 'T'.repeat(250),
        value: 'v'.repeat(250),
        unit: 'u'.repeat(50),
        ref_range: 'r'.repeat(400),
      }),
    );
    expect([long.printedName.length, long.value.length, long.unit?.length, long.refRange?.length]).toEqual([
      200, 200, 40, 300,
    ]);
    expect(long.refRange?.endsWith('…')).toBe(true);
  });

  it('keeps an antibiotic sensitivity table as text, not as lab values (2 Dec)', () => {
    const AST = 'ANTIBIOTIC SENSITIVITY';
    const out = normaliseLabRead({
      lab_name: 'City Hospital',
      report_date: '2026-10-12',
      rows: [
        row({
          test: 'Organism isolated',
          value: 'Escherichia coli',
          unit: null,
          ref_range: null,
          section: 'URINE CULTURE',
        }),
        row({
          test: 'Colony count',
          value: '>10^5 CFU/ml',
          unit: null,
          ref_range: null,
          section: 'URINE CULTURE',
        }),
        row({ test: 'Amikacin', value: 'S', unit: null, ref_range: 'MIC <=2', section: AST }),
        row({ test: 'Ampicillin', value: 'Resistant', unit: null, ref_range: null, section: AST }),
        row({ test: 'Nitrofurantoin', value: 'I', unit: null, ref_range: null, section: AST }),
      ],
      text_blocks: [{ title: '  Notes ', text: 'ESBL screen: negative  \n' }],
    });
    // The culture results stay lines to confirm; the table rows do not.
    expect(out.values.map((v) => v.printedName)).toEqual(['Organism isolated', 'Colony count']);
    expect(out.textBlocks).toEqual([
      { title: 'Notes', text: 'ESBL screen: negative' },
      { title: AST, text: 'Amikacin — S (MIC <=2)\nAmpicillin — Resistant\nNitrofurantoin — I' },
    ]);
    // A read with no blocks (older reads) gives an empty list; very long text is trimmed.
    expect(normaliseLabRead({ lab_name: null, report_date: null, rows: [] }).textBlocks).toEqual([]);
    const long = normaliseLabRead({
      lab_name: null,
      report_date: null,
      rows: [],
      text_blocks: [{ title: 'T', text: 'x'.repeat(5000) }],
    });
    expect(long.textBlocks[0]?.text.length).toBe(4000);
  });

  it('keeps only valid dates, tidies text and drops empty rows', () => {
    const out = normaliseLabRead({
      lab_name: '  Sunrise   Diagnostics ',
      report_date: '2026-02-30',
      rows: [row({ test: ' ' }), row({ value: '' }), row({ test: ' SGPT  (ALT) ', page: 0 })],
    });
    expect(out.labName).toBe('Sunrise Diagnostics');
    expect(out.reportDate).toBeNull();
    expect(out.values).toHaveLength(1);
    expect(out.values[0]).toMatchObject({ printedName: 'SGPT (ALT)', code: 'ALT', page: 1 });
    expect(normaliseLabRead({ lab_name: null, report_date: '2026-11-10', rows: [] }).reportDate).toBe(
      '2026-11-10',
    );
  });
});
