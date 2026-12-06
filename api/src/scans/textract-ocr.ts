import { AnalyzeDocumentCommand, TextractClient, type Block } from '@aws-sdk/client-textract';
import type { OcrLine } from '@swasthyaiq/shared';
import { textractCostInr } from '../usage/ai-cost';
import { clampConfidence, OcrError, type OcrReader, type OcrResult, type PageImage } from './ocr-engine';

/**
 * DIG-63: reads each page with Textract AnalyzeDocument (TABLES), in ap-south-1 (CLAUDE.md). One
 * call per page photo; the LINE blocks give the text in reading order with a confidence each.
 */

export const TEXTRACT_MODEL = 'textract-analyze-tables';

/** The send surface the reader needs (lets tests pass a fake client). */
export interface TextractSend {
  send(cmd: AnalyzeDocumentCommand): Promise<{ Blocks?: Block[] }>;
}

/** Errors that will not pass on a retry: the page itself is the problem. */
const PERMANENT = new Set([
  'InvalidParameterException',
  'UnsupportedDocumentException',
  'BadDocumentException',
  'DocumentTooLargeException',
  'AccessDeniedException',
]);

/** LINE blocks as lines of the given page. Textract confidence is 0–100. */
export function textractLines(blocks: Block[], page: number): OcrLine[] {
  return blocks
    .filter((b) => b.BlockType === 'LINE' && (b.Text ?? '').trim() !== '')
    .map((b) => ({
      page,
      text: (b.Text ?? '').trim(),
      confidence: clampConfidence((b.Confidence ?? 0) / 100),
    }));
}

export class TextractOcrReader implements OcrReader {
  readonly engine = 'textract' as const;
  private readonly client: TextractSend;

  constructor(region: string, client?: TextractSend) {
    this.client = client ?? new TextractClient({ region });
  }

  async read(pages: PageImage[]): Promise<OcrResult> {
    const started = Date.now();
    const lines: OcrLine[] = [];
    for (const [i, p] of pages.entries()) {
      let blocks: Block[];
      try {
        const out = await this.client.send(
          new AnalyzeDocumentCommand({ Document: { Bytes: p.data }, FeatureTypes: ['TABLES'] }),
        );
        blocks = out.Blocks ?? [];
      } catch (err) {
        const name = (err as Error).name;
        if (PERMANENT.has(name))
          throw new OcrError(name === 'AccessDeniedException' ? 'not_allowed' : 'bad_page', true);
        throw new OcrError('textract_unavailable', false);
      }
      lines.push(...textractLines(blocks, i + 1));
    }
    return {
      lines,
      units: pages.length,
      unitType: 'pages',
      costInr: textractCostInr(pages.length),
      model: TEXTRACT_MODEL,
      ms: Date.now() - started,
    };
  }
}
