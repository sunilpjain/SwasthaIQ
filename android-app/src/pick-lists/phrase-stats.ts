import type { PickListId } from '@swasthyaiq/shared';

/**
 * DIG-107 "Add to my list": phrases the doctor types often, counted on the phone from their own
 * signed consults. Nothing here leaves the phone; only a phrase the doctor taps Add on is saved
 * to their list. The counts are cleared on sign-out.
 */

/** A phrase is offered once it is in this many of the doctor's consults. */
export const SUGGEST_AFTER = 3;
/** Suggestions shown at a time under a chip row. */
export const SUGGEST_MAX = 3;
const MIN_LEN = 2;
const MAX_LEN = 60;
/** Phrases kept per list, so the file stays small; the least used go first. */
const KEEP_PER_LIST = 200;

export interface PhraseCount {
  text: string;
  /** Visit ids it was seen in (up to SUGGEST_AFTER; enough to know it qualifies). */
  visits: string[];
  lastSeen: string;
}

export interface PhraseStats {
  lists: Partial<Record<PickListId, Record<string, PhraseCount>>>;
  /** "Not now": suggestions the doctor hid, by list. */
  dismissed: Partial<Record<PickListId, string[]>>;
}

export const emptyStats = (): PhraseStats => ({ lists: {}, dismissed: {} });

const key = (s: string) => s.trim().toLowerCase();

/** Splits note text into short phrases: at commas, full stops, semicolons and new lines. */
export function splitPhrases(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[,.;\n\r]+/)) {
    // An eye tag ("OD: redness") counts as the phrase after it.
    const p = part
      .replace(/^\s*(OD|OS|OU)\s*:\s*/i, '')
      .trim()
      .replace(/\s+/g, ' ');
    if (p.length < MIN_LEN || p.length > MAX_LEN || /\d/.test(p)) continue;
    out.push(p);
  }
  return out;
}

/** Counts one signed consult's text per list (each phrase once per visit). */
export function recordConsult(
  stats: PhraseStats,
  visitId: string,
  texts: Partial<Record<PickListId, string[]>>,
  at: string,
): PhraseStats {
  const lists = { ...stats.lists };
  for (const [list, values] of Object.entries(texts) as [PickListId, string[]][]) {
    const counts = { ...(lists[list] ?? {}) };
    const seen = new Set<string>();
    for (const phrase of values.flatMap(splitPhrases)) {
      const k = key(phrase);
      if (seen.has(k)) continue;
      seen.add(k);
      const c = counts[k] ?? { text: phrase, visits: [], lastSeen: at };
      counts[k] = {
        // The doctor's latest way of writing it.
        text: phrase,
        visits: c.visits.includes(visitId) ? c.visits : [...c.visits, visitId].slice(-SUGGEST_AFTER),
        lastSeen: at,
      };
    }
    const kept = Object.entries(counts)
      .sort(([, a], [, b]) => b.visits.length - a.visits.length || b.lastSeen.localeCompare(a.lastSeen))
      .slice(0, KEEP_PER_LIST);
    lists[list] = Object.fromEntries(kept);
  }
  return { ...stats, lists };
}

/** Phrases to offer for a list: often typed, not already an option, not hidden with "Not now". */
export function suggestionsFor(
  stats: PhraseStats,
  list: PickListId,
  existing: readonly { label: string; phrase: string }[],
): string[] {
  const have = new Set(existing.flatMap((o) => [key(o.label), key(o.phrase)]));
  const hidden = new Set((stats.dismissed[list] ?? []).map(key));
  return Object.values(stats.lists[list] ?? {})
    .filter((c) => c.visits.length >= SUGGEST_AFTER && !have.has(key(c.text)) && !hidden.has(key(c.text)))
    .sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))
    .map((c) => c.text);
}

export function dismiss(stats: PhraseStats, list: PickListId, phrase: string): PhraseStats {
  const cur = stats.dismissed[list] ?? [];
  if (cur.some((d) => key(d) === key(phrase))) return stats;
  return { ...stats, dismissed: { ...stats.dismissed, [list]: [...cur, phrase] } };
}
