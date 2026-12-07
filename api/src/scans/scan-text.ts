import { OCR_CONFIDENCE_REVIEW, type OcrLine, type ProposalBatchInput } from '@swasthyaiq/shared';

/**
 * DIG-64: the text sent to the structurer from a scan's chosen reading, and the fixed rule that
 * keeps values from a poorly read scan amber. Deterministic code; no patient text is logged.
 */

type Item = ProposalBatchInput['items'][number];

/** Mark put before lines the OCR engine was unsure of; the prompt asks for low confidence there. */
export const UNCLEAR_MARK = '[unclear]';

/** Longest text sent to the structurer (a full page of dense handwriting is ~3,000 characters). */
export const SCAN_TEXT_MAX_CHARS = 30_000;

/**
 * The lines in reading order, page by page ("Page 2:" headings when there are several pages).
 * Lines read with low confidence start with [unclear]; blank lines are dropped.
 */
export function scanNoteText(lines: readonly OcrLine[]): string {
  const pages = [...new Set(lines.map((l) => l.page))].sort((a, b) => a - b);
  const out: string[] = [];
  for (const page of pages) {
    const text = lines
      .filter((l) => l.page === page && l.text.trim())
      .map((l) => (l.confidence < OCR_CONFIDENCE_REVIEW ? `${UNCLEAR_MARK} ` : '') + l.text.trim());
    if (!text.length) continue;
    if (pages.length > 1) out.push(`${out.length ? '\n' : ''}Page ${page}:`);
    out.push(...text);
  }
  return out.join('\n').slice(0, SCAN_TEXT_MAX_CHARS);
}

/** The highest confidence a value may keep when the page as a whole was hard to read (amber). */
export const POOR_SCAN_CONFIDENCE_CAP = 0.8;

/**
 * When the reading's mean confidence is below the OCR review threshold, every value is capped
 * below the proposal review threshold, so the doctor checks each one against the page (amber).
 */
export function capForReading(items: Item[], meanConfidence: number | null): Item[] {
  if (meanConfidence === null || meanConfidence >= OCR_CONFIDENCE_REVIEW) return items;
  return items.map((i) => ({ ...i, confidence: Math.min(i.confidence, POOR_SCAN_CONFIDENCE_CAP) }));
}
