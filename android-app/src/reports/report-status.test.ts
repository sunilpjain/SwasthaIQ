import type { PatientReport, ReportLabValue, ScanReading } from '@swasthyaiq/shared';
import { anyReading, engineSummary, linesByPage, queuedLine, reportLine, scanLine } from './report-status';
import type { QueuedUpload } from './upload-queue';

const base: PatientReport = {
  id: 'r1',
  patientId: 'p1',
  visitId: null,
  kind: 'lab_report',
  status: 'ready',
  errorCode: null,
  pages: 1,
  bytes: 1000,
  createdAt: '2026-11-30T05:00:00Z',
  createdByName: 'Dr. Saiyam Shah',
  summary: null,
  reportType: null,
  reportDate: '2026-11-26',
  lab: null,
};
const value = (abnormal: boolean): ReportLabValue => ({
  id: 'v',
  code: 'ALT',
  printedName: 'SGPT',
  section: null,
  value: '64',
  valueNum: 64,
  unit: 'U/L',
  refRange: '0–45',
  flag: abnormal ? 'H' : null,
  abnormal,
  confidence: 0.97,
  checks: [],
  page: 1,
  edited: false,
});

describe('report status lines (DIG-65)', () => {
  it('describes queued uploads', () => {
    const u: QueuedUpload = {
      clientUploadId: 'c1',
      patientId: 'p1',
      visitId: null,
      kind: 'lab_report',
      files: [1, 2].map((n) => ({ uri: `f${n}`, name: `${n}.jpg`, type: 'image/jpeg' as const, size: 1 })),
      createdAt: '',
      state: 'offline',
      message: null,
      tries: 1,
    };
    expect(queuedLine(u)).toEqual({
      title: 'Lab report · 2 pages',
      line: 'Waiting for a connection · saved on this phone',
      tone: 'busy',
    });
    expect(queuedLine({ ...u, state: 'failed', message: 'Too big' }).line).toBe('Not uploaded: Too big');
  });

  it('describes lab reports by what was read', () => {
    const lab = {
      id: 'l',
      reportDate: '2026-11-26',
      labName: 'Tapi Pathology Lab',
      confirmed: false,
      confirmedAt: null,
      textBlocks: [],
    };
    expect(reportLine({ ...base, lab: { ...lab, values: [value(true), value(false)] } })).toEqual({
      title: expect.stringMatching(/^Lab report · /),
      line: 'Tapi Pathology Lab · 2 values read · 1 outside range · not yet confirmed',
      tone: 'attention',
    });
    expect(reportLine({ ...base, lab: { ...lab, confirmed: true, values: [value(false)] } }).line).toBe(
      'Tapi Pathology Lab · 1 value read · confirmed',
    );
    expect(reportLine({ ...base, lab: { ...lab, values: [] } }).line).toMatch(/No test values/);
    // A culture with only its sensitivity table read as text (2 Dec).
    expect(
      reportLine({
        ...base,
        lab: { ...lab, values: [], textBlocks: [{ title: 'Antibiotic sensitivity', text: 'Amikacin — S' }] },
      }).line,
    ).toBe('Tapi Pathology Lab · Read as text: Antibiotic sensitivity · not yet confirmed');
  });

  it('describes reading, failures and narrative summaries', () => {
    expect(reportLine({ ...base, status: 'processing' })).toMatchObject({
      line: 'Reading the report…',
      tone: 'busy',
    });
    expect(reportLine({ ...base, status: 'failed', errorCode: 'refusal' })).toMatchObject({
      line: expect.stringMatching(/could not be read/),
      tone: 'error',
    });
    expect(
      reportLine({
        ...base,
        kind: 'narrative_report',
        reportType: 'USG abdomen',
        summary: 'Grade I fatty liver.',
        pages: 2,
      }),
    ).toMatchObject({
      title: expect.stringMatching(/^USG abdomen · .* · 2 pages$/),
      line: 'Grade I fatty liver.',
    });
    expect(anyReading([base, { ...base, status: 'processing' }])).toBe(true);
    expect(anyReading([base])).toBe(false);
  });
});

describe('scanned pages (DIG-62)', () => {
  it('says how many pages and when they were saved with the visit', () => {
    const scan = {
      id: 's1',
      patientId: 'p1',
      visitId: 'v1',
      pages: 3,
      bytes: 9000,
      createdAt: '2026-12-05T05:12:00Z',
      createdByName: 'Dr. Saiyam Shah',
      status: 'ready' as const,
      errorCode: null,
      engine: null,
      lines: null,
      structureStatus: null,
    };
    expect(scanLine(scan)).toEqual({
      title: 'Scanned pages · 3 pages',
      line: 'Saved with this visit at 10:42 am',
      tone: 'normal',
    });
    expect(scanLine({ ...scan, pages: 1 }).title).toBe('Scanned pages · 1 page');

    // DIG-63: reading the text.
    expect(scanLine({ ...scan, status: 'processing' })).toMatchObject({
      line: 'Saved with this visit at 10:42 am · reading the text…',
      tone: 'busy',
    });
    expect(scanLine({ ...scan, engine: 'vision', lines: 14 }).line).toBe(
      '14 lines read · saved with this visit at 10:42 am',
    );
    expect(scanLine({ ...scan, status: 'failed', errorCode: 'read_failed' })).toMatchObject({
      line: 'The text could not be read. The pages are saved; type what you need.',
      tone: 'attention',
    });
    expect(anyReading([{ ...scan, status: 'processing' }])).toBe(true);

    // DIG-64: the lines read become values for the note.
    const read = { ...scan, engine: 'vision' as const, lines: 14 };
    expect(scanLine({ ...read, structureStatus: 'pending' })).toEqual({
      title: 'Scanned pages · 3 pages',
      line: '14 lines read · picking out note values…',
      tone: 'busy',
    });
    expect(scanLine({ ...read, structureStatus: 'done' }).line).toBe(
      '14 lines read · values sent for your review',
    );
    expect(scanLine({ ...read, structureStatus: 'empty' }).line).toBe('14 lines read · no note values found');
    expect(scanLine({ ...read, structureStatus: 'failed' })).toMatchObject({
      line: '14 lines read · values could not be picked out; use the lines read',
      tone: 'attention',
    });
    expect(anyReading([{ ...read, structureStatus: 'pending' }])).toBe(true);
    expect(anyReading([{ ...read, structureStatus: 'done' }])).toBe(false);

    // A server without DIG-63 sends none of the reading fields.
    const older = { id: 's1', pages: 3, createdAt: scan.createdAt };
    expect(scanLine(older as unknown as typeof scan).line).toBe('Saved with this visit at 10:42 am');
  });

  it('compares the engines and groups the lines by page (DIG-63)', () => {
    const reading: ScanReading = {
      scanId: 's1',
      status: 'ready',
      errorCode: null,
      engine: 'vision',
      lines: [
        { page: 1, text: 'c/o pain', confidence: 0.95 },
        { page: 1, text: 'k/c/o DM', confidence: 0.7 },
        { page: 2, text: 'Tab Pan 40', confidence: 0.95 },
      ],
      reads: [
        {
          engine: 'textract',
          status: 'ok',
          errorCode: null,
          lines: 12,
          meanConfidence: 0.842,
          chosen: false,
          ms: 900,
        },
        {
          engine: 'vision',
          status: 'ok',
          errorCode: null,
          lines: 1,
          meanConfidence: 0.91,
          chosen: true,
          ms: 7000,
        },
      ],
    };
    expect(engineSummary(reading)).toBe('Claude vision 1 line, 91% (shown) · Textract 12 lines, 84%');
    expect(
      engineSummary({
        ...reading,
        reads: [{ ...reading.reads[0]!, status: 'failed', lines: 0, meanConfidence: null }],
      }),
    ).toBe('Textract could not read it');
    expect(linesByPage(reading).map((p) => [p.page, p.lines.length])).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });
});
