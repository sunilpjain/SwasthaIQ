import type { MessagesClient } from '../labs/lab-reader';
import { OcrError } from './ocr-engine';
import { VISION_OCR_SCHEMA, VisionOcrReader, visionLines } from './vision-ocr';

const PAGE = { data: Buffer.from([0xff, 0xd8, 0xff]), mediaType: 'image/jpeg' as const };

function fake(response: { stop_reason: string | null; text?: string } | Error) {
  const create = jest.fn(async () => {
    if (response instanceof Error) throw response;
    return {
      stop_reason: response.stop_reason,
      content: response.text === undefined ? [] : [{ type: 'text', text: response.text }],
      usage: { input_tokens: 2100, output_tokens: 300 },
    };
  });
  return { client: { messages: { create } } as unknown as MessagesClient, create };
}

const READ = {
  lines: [
    { page: 1, text: ' c/o  burning   epigastrium ', legibility: 'clear' },
    { page: 2, text: 'Rx [?] 40mg', legibility: 'partly_unclear' },
    { page: 9, text: 'illegible', legibility: 'unclear' },
    { page: 1, text: '  ', legibility: 'clear' },
  ],
};

describe('Claude vision OCR (DIG-63)', () => {
  it('maps legibility to a fixed confidence and keeps pages in range', () => {
    expect(visionLines(READ as Parameters<typeof visionLines>[0], 2)).toEqual([
      { page: 1, text: 'c/o burning epigastrium', confidence: 0.95 },
      { page: 2, text: 'Rx [?] 40mg', confidence: 0.7 },
      { page: 2, text: 'illegible', confidence: 0.4 },
    ]);
  });

  it('sends every page as an image to the India-only model with a JSON schema', async () => {
    const { client, create } = fake({ stop_reason: 'end_turn', text: JSON.stringify(READ) });
    const out = await new VisionOcrReader('ap-south-1', client).read([PAGE, PAGE]);
    const req = (create.mock.calls[0] as unknown as [Record<string, unknown>])[0] as {
      model: string;
      output_config: unknown;
      messages: { content: { type: string }[] }[];
    };
    expect(req.model).toBe('in.anthropic.claude-opus-5');
    expect(req.output_config).toEqual({
      effort: 'medium',
      format: { type: 'json_schema', schema: VISION_OCR_SCHEMA },
    });
    expect(req.messages[0]?.content.map((c) => c.type)).toEqual(['image', 'image', 'text']);
    expect(out).toMatchObject({ units: 2400, unitType: 'tokens' });
    expect(out.lines).toHaveLength(3);
  });

  it.each([
    ['a refusal', { stop_reason: 'refusal', text: '' }, 'refusal', true],
    ['hitting the output limit', { stop_reason: 'max_tokens', text: '{' }, 'max_tokens', true],
    ['throttling', Object.assign(new Error('slow down'), { status: 429 }), 'vision_unavailable', false],
    ['a server error', Object.assign(new Error('oops'), { status: 503 }), 'vision_unavailable', false],
    ['a bad request', Object.assign(new Error('bad'), { status: 400 }), 'bad_request', true],
  ])('%s', async (_name, response, reason, permanent) => {
    const { client } = fake(response as Parameters<typeof fake>[0]);
    const err = await new VisionOcrReader('ap-south-1', client).read([PAGE]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OcrError);
    expect(err).toMatchObject({ reason, permanent });
  });
});
