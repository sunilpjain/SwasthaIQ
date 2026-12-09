import type { CostRateId } from '@swasthyaiq/shared';

/**
 * DIG-77: prices the units every AI call records (usage_events) with the admin's rate table.
 * Deterministic and free of I/O so it can be tested with tables. Rupees are rounded to paise only
 * at the end.
 */

export type Rates = Record<CostRateId, number>;

/** usage_events summed per IST day, event type, model and origin. */
export interface UsageGroup {
  day: string;
  eventType: string;
  model: string | null;
  /** llm.structure for a scanned page rather than a dictation. */
  fromScan: boolean;
  calls: number;
  units: number;
  /** Token split, summed over the calls that recorded it. */
  inputTokens: number;
  outputTokens: number;
  /** Calls that recorded only a token total (before DIG-77), priced at their stored cost. */
  legacyCalls: number;
  legacyCostInr: number;
}

export interface CostItem {
  item: string;
  engine: string;
  calls: number;
  quantity: number;
  unit: string;
  /** null when no rate covers this engine or model. */
  rupees: number | null;
}

export interface CostSummary {
  items: CostItem[];
  days: { day: string; rupees: number }[];
  aiRupees: number;
  unpriced: string[];
}

export const OPUS5_MODEL = 'in.anthropic.claude-opus-5';
/** usage_events types that are AI calls; speech is every 'stt.<engine>'. */
export const AI_EVENT_TYPES = [
  'llm.structure',
  'ai.scan_read',
  'ai.lab_extract',
  'ai.report_summary',
  'ocr.textract',
];

const ENGINE_LABEL: Record<string, string> = { sarvam: 'Sarvam', transcribe: 'Amazon Transcribe' };
const TOKEN_ITEM: Record<string, string> = {
  'ai.scan_read': 'Page reading',
  'ai.lab_extract': 'Lab report reading',
  'ai.report_summary': 'Other report summary',
};

const paise = (v: number): number => Math.round(v * 100) / 100;

function itemOf(g: UsageGroup): { item: string; engine: string } {
  if (g.eventType.startsWith('stt.')) {
    const e = g.eventType.slice(4);
    return { item: 'Speech to text', engine: ENGINE_LABEL[e] ?? e };
  }
  if (g.eventType === 'ocr.textract') return { item: 'Page reading', engine: 'Textract' };
  const model = g.model === OPUS5_MODEL ? 'Claude Opus 5' : (g.model ?? 'Unknown model');
  if (g.eventType === 'ai.scan_read') return { item: 'Page reading', engine: `Claude vision (${model})` };
  if (g.eventType === 'llm.structure')
    return { item: g.fromScan ? 'Scanned page → note' : 'Dictation → note', engine: model };
  return { item: TOKEN_ITEM[g.eventType] ?? g.eventType, engine: model };
}

/** Rupees for one group, or null when no rate covers it. */
export function priceGroup(g: UsageGroup, r: Rates): number | null {
  if (g.eventType.startsWith('stt.')) {
    return g.eventType === 'stt.sarvam' ? (g.units / 60) * r.sarvam_stt : null;
  }
  if (g.eventType === 'ocr.textract') return g.units * r.textract_page * r.usd_inr;
  if (g.model !== OPUS5_MODEL) return null;
  const usd = (g.inputTokens * r.opus5_input + g.outputTokens * r.opus5_output) / 1e6;
  return usd * r.usd_inr + g.legacyCostInr;
}

function quantityOf(g: UsageGroup): { quantity: number; unit: string } {
  if (g.eventType.startsWith('stt.')) return { quantity: g.units / 60, unit: 'audio minutes' };
  if (g.eventType === 'ocr.textract') return { quantity: g.units, unit: 'pages' };
  return { quantity: g.units, unit: 'tokens' };
}

export function priceUsage(groups: UsageGroup[], rates: Rates): CostSummary {
  const items = new Map<string, CostItem>();
  const days = new Map<string, number>();
  const unpriced = new Set<string>();
  let ai = 0;
  for (const g of groups) {
    const { item, engine } = itemOf(g);
    const { quantity, unit } = quantityOf(g);
    const rupees = priceGroup(g, rates);
    if (rupees === null) unpriced.add(`${item}: ${engine}`);
    const key = `${item}\u0000${engine}`;
    const it = items.get(key) ?? { item, engine, calls: 0, quantity: 0, unit, rupees: null };
    it.calls += g.calls;
    it.quantity += quantity;
    if (rupees !== null) it.rupees = (it.rupees ?? 0) + rupees;
    items.set(key, it);
    ai += rupees ?? 0;
    days.set(g.day, (days.get(g.day) ?? 0) + (rupees ?? 0));
  }
  return {
    items: [...items.values()]
      .map((i) => ({
        ...i,
        quantity: Math.round(i.quantity * 10) / 10,
        rupees: i.rupees === null ? null : paise(i.rupees),
      }))
      .sort((a, b) => (b.rupees ?? -1) - (a.rupees ?? -1) || a.item.localeCompare(b.item)),
    days: [...days.entries()]
      .map(([day, rupees]) => ({ day, rupees: paise(rupees) }))
      .sort((a, b) => b.day.localeCompare(a.day)),
    aiRupees: paise(ai),
    unpriced: [...unpriced].sort(),
  };
}

/** The fixed monthly AWS cost spread evenly over the year's days. */
export function fixedShare(monthlyInr: number, days: number): number {
  return paise(((monthlyInr * 12) / 365) * days);
}
