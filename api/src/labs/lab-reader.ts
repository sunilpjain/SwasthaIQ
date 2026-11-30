import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk';
import { RAW_LAB_SCHEMA, type RawLabRead } from './lab-normalise';

/**
 * DIG-66: reads a lab report (PDF or page photos) with Claude vision on Bedrock and returns the
 * rows exactly as printed. Model and routing follow CLAUDE.md: Opus 5 through the India-only
 * inference profile, via InvokeModel (AnthropicBedrock). Structured outputs give valid JSON.
 * Report content is never logged; callers log ids, token counts and timings only.
 */

export const LAB_MODEL = 'in.anthropic.claude-opus-5';

export type LabFile =
  | { kind: 'pdf'; data: Buffer }
  | { kind: 'images'; pages: { data: Buffer; mediaType: 'image/jpeg' | 'image/png' }[] };

export interface LabReadResult {
  raw: RawLabRead;
  model: string;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

export interface LabReader {
  read(file: LabFile): Promise<LabReadResult>;
}

/** The model stopped without a complete answer (refusal, output limit). The doctor types values. */
export class LabReadError extends Error {
  constructor(readonly reason: string) {
    super(`lab report could not be read: ${reason}`);
  }
}

export const LAB_SYSTEM = [
  'You transcribe Indian laboratory reports (PDFs or phone photos) for a clinic app.',
  'Return one row for every test result printed on the report, in printed order, exactly as printed:',
  'the test name, the result, the unit, the reference range and the flag.',
  'Copy text; do not correct, convert or interpret it. Keep values like "Non-reactive", "Nil", "++" or "2-4" as words.',
  'flag is the high/low mark printed next to the result (H, L, High, Low, ↑, ↓, *), or null when none is printed.',
  'section is the panel heading the row sits under (e.g. "LIPID PROFILE"), or null.',
  'page is the 1-based page (or photo) number.',
  'Photos may be tilted: follow each row across carefully and never move a value to another row.',
  'Set unclear to true when any part of a row is hard to read; never guess a value you cannot read.',
  'Skip the patient details block, signatures, notes and page footers.',
  'lab_name is the laboratory name in the letterhead. report_date is the reported date (or the collection',
  'date if no reported date) as YYYY-MM-DD; null if not shown.',
].join(' ');

/** The messages.create surface the reader needs (lets tests pass a fake client). */
export interface MessagesClient {
  messages: Pick<AnthropicBedrock['messages'], 'create'>;
}

export class BedrockLabReader implements LabReader {
  private readonly client: MessagesClient;

  constructor(region: string, client?: MessagesClient) {
    this.client = client ?? new AnthropicBedrock({ awsRegion: region });
  }

  async read(file: LabFile): Promise<LabReadResult> {
    const pages =
      file.kind === 'pdf'
        ? [
            {
              type: 'document' as const,
              source: {
                type: 'base64' as const,
                media_type: 'application/pdf' as const,
                data: file.data.toString('base64'),
              },
            },
          ]
        : file.pages.map((p) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: p.mediaType, data: p.data.toString('base64') },
          }));
    const started = Date.now();
    const res = await this.client.messages.create({
      model: LAB_MODEL,
      max_tokens: 16000,
      system: LAB_SYSTEM,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: RAW_LAB_SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [...pages, { type: 'text', text: 'Transcribe every test result on this lab report.' }],
        },
      ],
    });
    const ms = Date.now() - started;
    if (res.stop_reason !== 'end_turn') throw new LabReadError(res.stop_reason ?? 'unknown');
    const text = res.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') throw new LabReadError('no_text');
    return {
      raw: JSON.parse(text.text) as RawLabRead,
      model: LAB_MODEL,
      inputTokens: res.usage.input_tokens,
      outputTokens: res.usage.output_tokens,
      ms,
    };
  }
}

/** Local runs and tests without AWS: reading is not available. */
export class UnavailableLabReader implements LabReader {
  async read(): Promise<LabReadResult> {
    throw new LabReadError('not_configured');
  }
}
