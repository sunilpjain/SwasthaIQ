import { PROPOSAL_CONFIDENCE_REVIEW, type OcrLine, type ProposalBatchInput } from '@swasthyaiq/shared';
import { structureSystem } from '../dictation/structure-prompt';
import { capForReading, POOR_SCAN_CONFIDENCE_CAP, SCAN_TEXT_MAX_CHARS, scanNoteText } from './scan-text';

type Item = ProposalBatchInput['items'][number];

const line = (page: number, text: string, confidence = 0.95): OcrLine => ({ page, text, confidence });

describe('scanNoteText (DIG-64)', () => {
  it.each<[string, OcrLine[], string]>([
    ['one page, no headings', [line(1, 'c/o pain'), line(1, 'Rx')], 'c/o pain\nRx'],
    [
      'marks unclear lines',
      [line(1, 'c/o pain'), line(1, 'Tab Pan 40', 0.6)],
      'c/o pain\n[unclear] Tab Pan 40',
    ],
    ['0.8 is clear enough', [line(1, 'BP 130/80', 0.8)], 'BP 130/80'],
    ['drops blank lines and trims', [line(1, '  c/o pain '), line(1, '   ')], 'c/o pain'],
    [
      'pages in order, with headings',
      [line(2, 'Rx'), line(1, 'c/o pain'), line(2, 'Tab Pan 40')],
      'Page 1:\nc/o pain\n\nPage 2:\nRx\nTab Pan 40',
    ],
    ['nothing read', [], ''],
  ])('%s', (_name, lines, want) => {
    expect(scanNoteText(lines)).toBe(want);
  });

  it('caps the length', () => {
    const lines = Array.from({ length: 2000 }, (_, i) => line(1, `line ${i} `.repeat(4)));
    expect(scanNoteText(lines).length).toBe(SCAN_TEXT_MAX_CHARS);
  });
});

describe('capForReading (DIG-64)', () => {
  it('caps below the proposal review threshold', () => {
    expect(POOR_SCAN_CONFIDENCE_CAP).toBeLessThan(PROPOSAL_CONFIDENCE_REVIEW);
  });

  const items: Item[] = [
    { section: 'vitals', key: 'bp', value: '130/80', confidence: 0.95 },
    { section: 'vitals', key: 'pulse', value: '82', confidence: 0.6 },
  ];

  it.each<[string, number | null, number[]]>([
    ['clear page: unchanged', 0.9, [0.95, 0.6]],
    ['at the threshold: unchanged', 0.8, [0.95, 0.6]],
    ['no mean confidence: unchanged', null, [0.95, 0.6]],
    ['hard to read: every value amber', 0.7, [POOR_SCAN_CONFIDENCE_CAP, 0.6]],
  ])('%s', (_name, mean, want) => {
    expect(capForReading(items, mean).map((i) => i.confidence)).toEqual(want);
  });
});

describe('scan prompt (DIG-64)', () => {
  it('tells the model the text is an OCR reading of a handwritten page', () => {
    const p = structureSystem('gastro', 'scan');
    expect(p).toMatch(/read by OCR/);
    expect(p).toMatch(/\[unclear\]/);
    expect(p).toMatch(/k\/c\/o known case of/);
    expect(p).not.toMatch(/speech recognition/);
  });

  it('leaves the dictation prompt as it was', () => {
    const p = structureSystem('eye');
    expect(p).toMatch(/speech recognition/);
    expect(p).not.toMatch(/OCR/);
  });
});
