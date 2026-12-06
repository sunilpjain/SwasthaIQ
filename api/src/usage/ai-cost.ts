/**
 * Approximate cost of an AI call for the admin dashboard's same-day cost (CLAUDE.md: every AI
 * call records its units). List prices in USD per million tokens (Anthropic list price for
 * Opus 5; Bedrock's India-profile price may differ slightly) and a fixed exchange rate.
 */
export const USD_TO_INR = 85;

const PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  'in.anthropic.claude-opus-5': { input: 5, output: 25 },
};

/** Rupees, rounded to paise; 0 for an unknown model. */
export function tokenCostInr(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICE_PER_MTOK[model];
  if (!p) return 0;
  const usd = (p.input * inputTokens + p.output * outputTokens) / 1e6;
  return Math.round(usd * USD_TO_INR * 100) / 100;
}

/** Sarvam streaming speech-to-text, pay-as-you-go list price (excluding GST), DIG-25. */
export const SARVAM_STT_INR_PER_MIN = 0.49;

/** Rupees for seconds of streamed audio, rounded to paise. */
export function sttCostInr(seconds: number): number {
  return Math.round((seconds / 60) * SARVAM_STT_INR_PER_MIN * 100) / 100;
}

/**
 * Textract AnalyzeDocument with TABLES, list price per page (USD 15 per 1,000 pages for the first
 * million a month). Used for scanned pages (DIG-63).
 */
export const TEXTRACT_TABLES_USD_PER_PAGE = 0.015;

/** Rupees for pages read by Textract, rounded to paise. */
export function textractCostInr(pages: number): number {
  return Math.round(pages * TEXTRACT_TABLES_USD_PER_PAGE * USD_TO_INR * 100) / 100;
}
