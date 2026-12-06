import type { Block } from '@aws-sdk/client-textract';
import { OcrError } from './ocr-engine';
import { TextractOcrReader, textractLines, type TextractSend } from './textract-ocr';

const PAGE = { data: Buffer.from([0xff, 0xd8, 0xff]), mediaType: 'image/jpeg' as const };

const blocks: Block[] = [
  { BlockType: 'PAGE' },
  { BlockType: 'LINE', Text: ' C/o pain abdomen ', Confidence: 92.4 },
  { BlockType: 'WORD', Text: 'pain', Confidence: 99 },
  { BlockType: 'LINE', Text: '   ', Confidence: 80 },
  { BlockType: 'LINE', Text: 'Tab Pan 40 OD', Confidence: 41.26 },
];

function fake(impl: () => Promise<{ Blocks?: Block[] }>) {
  const send = jest.fn((_cmd: unknown) => impl());
  return { client: { send } as unknown as TextractSend, send };
}

describe('Textract OCR (DIG-63)', () => {
  it('keeps LINE blocks in order with a 0–1 confidence', () => {
    expect(textractLines(blocks, 2)).toEqual([
      { page: 2, text: 'C/o pain abdomen', confidence: 0.924 },
      { page: 2, text: 'Tab Pan 40 OD', confidence: 0.413 },
    ]);
  });

  it('reads each page with AnalyzeDocument TABLES and counts pages for usage', async () => {
    const { client, send } = fake(async () => ({ Blocks: blocks }));
    const out = await new TextractOcrReader('ap-south-1', client).read([PAGE, PAGE]);
    expect(send).toHaveBeenCalledTimes(2);
    const input = (send.mock.calls as unknown as unknown[][])[0]?.[0] as {
      input: { FeatureTypes: string[]; Document: { Bytes: Buffer } };
    };
    expect(input.input.FeatureTypes).toEqual(['TABLES']);
    expect(input.input.Document.Bytes).toBe(PAGE.data);
    expect(out.lines.map((l) => l.page)).toEqual([1, 1, 2, 2]);
    expect(out).toMatchObject({ units: 2, unitType: 'pages' });
    expect(out.costInr).toBeGreaterThan(0);
  });

  it.each([
    ['ThrottlingException', 'textract_unavailable', false],
    ['InternalServerError', 'textract_unavailable', false],
    ['BadDocumentException', 'bad_page', true],
    ['AccessDeniedException', 'not_allowed', true],
  ])('%s is %s (permanent: %s)', async (name, reason, permanent) => {
    const { client } = fake(async () => {
      throw Object.assign(new Error('x'), { name });
    });
    const err = await new TextractOcrReader('ap-south-1', client).read([PAGE]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OcrError);
    expect(err).toMatchObject({ reason, permanent });
  });
});
