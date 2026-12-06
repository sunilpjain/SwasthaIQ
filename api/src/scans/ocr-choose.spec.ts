import type { OcrEngine, OcrLine } from '@swasthyaiq/shared';
import { chooseReading } from './ocr-choose';

/** DIG-63: the rule that picks which engine's reading the doctor sees. */

const lines = (n: number, confidence: number, text = 'Pain abdomen 2 days'): OcrLine[] =>
  Array.from({ length: n }, () => ({ page: 1, text, confidence }));

const T = (l: OcrLine[]) => ({ engine: 'textract' as OcrEngine, lines: l });
const V = (l: OcrLine[]) => ({ engine: 'vision' as OcrEngine, lines: l });

describe('chooseReading (DIG-63)', () => {
  it.each<[string, ReturnType<typeof T>[], OcrEngine | null]>([
    ['nothing read', [], null],
    ['both empty', [T([]), V([])], null],
    ['only Textract read lines', [T(lines(3, 0.9)), V([])], 'textract'],
    ['only vision read lines', [T([]), V(lines(3, 0.4))], 'vision'],
    ['one engine only (forced)', [T(lines(2, 0.6))], 'textract'],
    ['Textract read under half the text', [T(lines(2, 0.99)), V(lines(5, 0.7))], 'vision'],
    ['vision read under half the text', [T(lines(6, 0.6)), V(lines(2, 0.95))], 'textract'],
    ['Textract clearly more confident', [T(lines(4, 0.97)), V(lines(4, 0.7))], 'textract'],
    ['vision clearly more confident', [T(lines(4, 0.6)), V(lines(4, 0.95))], 'vision'],
    ['close confidence goes to vision', [T(lines(4, 0.97)), V(lines(4, 0.95))], 'vision'],
    ['order of candidates does not matter', [V(lines(4, 0.95)), T(lines(4, 0.97))], 'vision'],
  ])('%s', (_name, candidates, expected) => {
    expect(chooseReading(candidates)).toBe(expected);
  });
});
