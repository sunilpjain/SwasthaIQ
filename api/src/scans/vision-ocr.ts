import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk';
import type { OcrLine } from '@swasthyaiq/shared';
import { LAB_MODEL, type MessagesClient } from '../labs/lab-reader';
import { tokenCostInr } from '../usage/ai-cost';
import { clampConfidence, OcrError, type OcrReader, type OcrResult, type PageImage } from './ocr-engine';

/**
 * DIG-63: reads the page photos of a scan with Claude vision on Bedrock (Opus 5 through the
 * India-only profile, CLAUDE.md), one call for all pages. The model transcribes each line as
 * written and says how legible it is; the confidence comes from that label by fixed code, since a
 * model's own numbers are not calibrated.
 */

export const VISION_OCR_MODEL = LAB_MODEL;

export const LEGIBILITY = ['clear', 'partly_unclear', 'unclear'] as const;
export type Legibility = (typeof LEGIBILITY)[number];

/** Confidence for each legibility label (fixed, so the engines can be compared by rule). */
export const LEGIBILITY_CONFIDENCE: Record<Legibility, number> = {
  clear: 0.95,
  partly_unclear: 0.7,
  unclear: 0.4,
};

export const VISION_OCR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lines'],
  properties: {
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['page', 'text', 'legibility'],
        properties: {
          page: { type: 'integer' },
          text: { type: 'string' },
          legibility: { type: 'string', enum: [...LEGIBILITY] },
        },
      },
    },
  },
} as const;

export const VISION_OCR_SYSTEM = [
  'You transcribe pages scanned in an Indian clinic (gastroenterology and ophthalmology): handwritten',
  'consultation notes, old prescriptions, referral letters and printed records, for a doctor to review.',
  'Return every line of writing, page by page, top to bottom, in reading order, exactly as written.',
  'Copy; do not correct spelling, expand abbreviations (c/o, k/c/o, BD, TDS, OD, OS, OU, RE, LE),',
  'translate, summarise or interpret. Keep Gujarati, Hindi and Marathi in the script they are written in.',
  'Keep numbers, units, doses and dates as written. A table row is one line, cells separated by " | ".',
  'Skip crossed-out text, letterhead logos, stamps and signatures. Write a word you cannot read as [?];',
  'never guess. page is the 1-based page (photo) number.',
  'legibility: clear when every word is plain; partly_unclear when some words are hard to read or [?];',
  'unclear when most of the line is hard to read.',
].join(' ');

interface RawVisionRead {
  lines: { page: number; text: string; legibility: Legibility }[];
}

/** The model's lines as OCR lines: trimmed, empty ones dropped, pages kept within range. */
export function visionLines(raw: RawVisionRead, pageCount: number): OcrLine[] {
  return raw.lines
    .map((l) => ({
      page: Math.min(Math.max(1, Math.round(l.page) || 1), Math.max(1, pageCount)),
      text: l.text.replace(/\s+/g, ' ').trim(),
      confidence: clampConfidence(LEGIBILITY_CONFIDENCE[l.legibility] ?? LEGIBILITY_CONFIDENCE.unclear),
    }))
    .filter((l) => l.text !== '');
}

export class VisionOcrReader implements OcrReader {
  readonly engine = 'vision' as const;
  private readonly client: MessagesClient;

  constructor(region: string, client?: MessagesClient) {
    this.client = client ?? new AnthropicBedrock({ awsRegion: region });
  }

  async read(pages: PageImage[]): Promise<OcrResult> {
    const started = Date.now();
    let res: Awaited<ReturnType<MessagesClient['messages']['create']>>;
    try {
      res = await this.client.messages.create({
        model: VISION_OCR_MODEL,
        max_tokens: 16000,
        system: VISION_OCR_SYSTEM,
        output_config: {
          effort: 'medium',
          format: { type: 'json_schema', schema: VISION_OCR_SCHEMA as unknown as Record<string, unknown> },
        },
        messages: [
          {
            role: 'user',
            content: [
              ...pages.map((p) => ({
                type: 'image' as const,
                source: { type: 'base64' as const, media_type: p.mediaType, data: p.data.toString('base64') },
              })),
              { type: 'text' as const, text: 'Transcribe every line on these pages.' },
            ],
          },
        ],
      });
    } catch (err) {
      // Throttling and server errors pass; a request the API refuses (4xx) will not.
      const status = (err as { status?: number }).status;
      const permanent = typeof status === 'number' && status >= 400 && status < 500 && status !== 429;
      throw new OcrError(permanent ? 'bad_request' : 'vision_unavailable', permanent);
    }
    if (!('stop_reason' in res)) throw new OcrError('no_text', true);
    if (res.stop_reason !== 'end_turn') throw new OcrError(res.stop_reason ?? 'unknown', true);
    const text = res.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') throw new OcrError('no_text', true);
    const lines = visionLines(JSON.parse(text.text) as RawVisionRead, pages.length);
    const { input_tokens: input, output_tokens: output } = res.usage;
    return {
      lines,
      units: input + output,
      unitType: 'tokens',
      inputTokens: input,
      outputTokens: output,
      costInr: tokenCostInr(VISION_OCR_MODEL, input, output),
      model: VISION_OCR_MODEL,
      ms: Date.now() - started,
    };
  }
}
