import {
  BedrockLabReader,
  LAB_MODEL,
  LabReadError,
  UnavailableLabReader,
  type MessagesClient,
} from './lab-reader';
import { RAW_LAB_SCHEMA, type RawLabRead } from './lab-normalise';

const READ: RawLabRead = {
  lab_name: 'Sunrise Diagnostics',
  report_date: '2026-11-10',
  rows: [
    {
      page: 1,
      section: 'LFT',
      test: 'SGPT (ALT)',
      value: '81',
      unit: 'U/L',
      ref_range: '7 - 56',
      flag: 'H',
      unclear: false,
    },
  ],
};

function fakeClient(response: { stop_reason: string | null; text?: string }) {
  const create = jest.fn().mockResolvedValue({
    stop_reason: response.stop_reason,
    content: response.text === undefined ? [] : [{ type: 'text', text: response.text }],
    usage: { input_tokens: 3200, output_tokens: 480 },
  });
  return { client: { messages: { create } } as unknown as MessagesClient, create };
}

describe('BedrockLabReader (DIG-66)', () => {
  it('sends a PDF as one document block, India-only model, JSON schema output', async () => {
    const { client, create } = fakeClient({ stop_reason: 'end_turn', text: JSON.stringify(READ) });
    const out = await new BedrockLabReader('ap-south-1', client).read({
      kind: 'pdf',
      data: Buffer.from('%PDF-1.4'),
    });

    expect(out).toMatchObject({ raw: READ, model: LAB_MODEL, inputTokens: 3200, outputTokens: 480 });
    const req = create.mock.calls[0][0];
    expect(req.model).toBe('in.anthropic.claude-opus-5');
    expect(req.output_config).toEqual({
      effort: 'medium',
      format: { type: 'json_schema', schema: RAW_LAB_SCHEMA },
    });
    const content = req.messages[0].content;
    expect(content[0]).toEqual({
      type: 'document',
      source: {
        type: 'base64',
        media_type: 'application/pdf',
        data: Buffer.from('%PDF-1.4').toString('base64'),
      },
    });
    expect(content.at(-1).type).toBe('text');
  });

  it('sends photos as one image block per page, in order', async () => {
    const { client, create } = fakeClient({ stop_reason: 'end_turn', text: JSON.stringify(READ) });
    await new BedrockLabReader('ap-south-1', client).read({
      kind: 'images',
      pages: [
        { data: Buffer.from('p1'), mediaType: 'image/jpeg' },
        { data: Buffer.from('p2'), mediaType: 'image/png' },
      ],
    });
    const content = create.mock.calls[0][0].messages[0].content;
    expect(content.map((b: { type: string }) => b.type)).toEqual(['image', 'image', 'text']);
    expect(content[1].source).toEqual({
      type: 'base64',
      media_type: 'image/png',
      data: Buffer.from('p2').toString('base64'),
    });
  });

  it('fails with a reason when the model refuses, runs out of tokens or returns no text', async () => {
    for (const [stop, text, reason] of [
      ['refusal', 'x', 'refusal'],
      ['max_tokens', '{"rows":', 'max_tokens'],
      ['end_turn', undefined, 'no_text'],
    ] as const) {
      const { client } = fakeClient({ stop_reason: stop, text });
      await expect(
        new BedrockLabReader('ap-south-1', client).read({ kind: 'pdf', data: Buffer.from('x') }),
      ).rejects.toEqual(new LabReadError(reason));
    }
  });

  it('is unavailable without AWS (local runs and tests)', async () => {
    await expect(new UnavailableLabReader().read()).rejects.toBeInstanceOf(LabReadError);
  });
});
