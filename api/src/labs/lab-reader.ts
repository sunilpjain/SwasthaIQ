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

/** A narrative report (USG, OGD, CT, OCT…) read into a short summary (DIG-65). */
export interface NarrativeRead {
  report_type: string | null;
  report_date: string | null;
  summary: string;
}

export interface NarrativeReadResult {
  raw: NarrativeRead;
  model: string;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

export interface LabReader {
  read(file: LabFile): Promise<LabReadResult>;
  summarise(file: LabFile): Promise<NarrativeReadResult>;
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
  'section is the full heading path the row sits under, outermost first, joined with " - " (e.g.',
  '"ROUTINE URINE ANALYSIS - CHEMICAL EXAMINATION", or "LIPID PROFILE" when there is one heading), or null.',
  'When one test prints several parts on their own rows (e.g. Result, Pattern, Titre, Intensity, Interpretation,',
  'Method), name each row after the test and the part, e.g. "ANA by IFA - Pattern", never the part alone.',
  'page is the 1-based page (or photo) number.',
  'Photos may be tilted: follow each row across carefully and never move a value to another row.',
  'Set unclear to true when any part of a row is hard to read; never guess a value you cannot read.',
  'Skip the patient details block, signatures, notes, page footers, cover letters and status summaries.',
  'Skip tests that have no result yet (e.g. "In-Progress", "Pending", "Awaited").',
  'Lines that only name a method, such as "(Colorimetry)" or "(transmission refractometry)", are not rows.',
  'When a unit is printed inside the result (e.g. "1-2 /hpf", "30.0 ml"), put the unit in unit.',
  'Culture reports: the organism, colony count, growth and similar results are rows. An antibiotic',
  'sensitivity (susceptibility) table is NOT rows: put it in text_blocks as one block, titled as printed',
  '(e.g. "Antibiotic sensitivity"), with one line per antibiotic as printed, e.g. "Amikacin  S  MIC 2".',
  'Any other table that is not test results is also a text block. Leave text_blocks empty when there are none.',
  'lab_name is the laboratory name in the letterhead. report_date is the reported date (or the collection',
  'date if no reported date) as YYYY-MM-DD; null if not shown.',
].join(' ');

export const NARRATIVE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['report_type', 'report_date', 'summary'],
  properties: {
    report_type: { type: ['string', 'null'] },
    report_date: { type: ['string', 'null'] },
    summary: { type: 'string' },
  },
} as const;

export const NARRATIVE_SYSTEM = [
  'You read Indian diagnostic reports (ultrasound, endoscopy, CT, MRI, OCT and similar; PDFs or phone photos)',
  'for a doctor in a clinic app.',
  'report_type is the study as named on the report, e.g. "USG abdomen", "Upper GI endoscopy", "OCT macula OU".',
  'report_date is the report date as YYYY-MM-DD, or null if not shown.',
  'summary is at most 60 words in English: the key findings and the impression or conclusion, with',
  'measurements and the side or eye where given. Use only what the report says; do not add advice or a diagnosis',
  'of your own. Leave out the patient details, the referring doctor and the signature.',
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
    const out = await this.call(
      file,
      LAB_SYSTEM,
      RAW_LAB_SCHEMA,
      'Transcribe every test result on this lab report.',
    );
    return { ...out, raw: out.raw as RawLabRead };
  }

  async summarise(file: LabFile): Promise<NarrativeReadResult> {
    const out = await this.call(file, NARRATIVE_SYSTEM, NARRATIVE_SCHEMA, 'Summarise this report.');
    return { ...out, raw: out.raw as NarrativeRead };
  }

  private async call(file: LabFile, system: string, schema: object, ask: string) {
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
      system,
      output_config: {
        effort: 'medium',
        format: { type: 'json_schema', schema: schema as Record<string, unknown> },
      },
      messages: [{ role: 'user', content: [...pages, { type: 'text', text: ask }] }],
    });
    const ms = Date.now() - started;
    if (res.stop_reason !== 'end_turn') throw new LabReadError(res.stop_reason ?? 'unknown');
    const text = res.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') throw new LabReadError('no_text');
    return {
      raw: JSON.parse(text.text) as unknown,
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

  async summarise(): Promise<NarrativeReadResult> {
    throw new LabReadError('not_configured');
  }
}
