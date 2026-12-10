import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { File, Paths } from 'expo-file-system';
import {
  customFromList,
  effectivePickList,
  PICK_OWN_MAX,
  type PickListId,
  type PickOption,
} from '@swasthyaiq/shared';
import { dismiss, emptyStats, recordConsult, suggestionsFor, type PhraseStats } from './phrase-stats';
import { api } from '../auth/SessionProvider';
import { PickListStore, type PickListSnapshot } from './pick-list-store';

/** DIG-107: the doctor's own lists, kept in the app's document folder (no patient data). */
const file = () => new File(Paths.document, 'pick-lists.json');

// The api is read on each call, not when this file loads: SessionProvider imports this file to
// clear the lists on sign-out.
export const pickListStore = new PickListStore(
  { pickLists: () => api.pickLists(), savePickList: (l, u) => api.savePickList(l, u) },
  {
    async load() {
      const f = file();
      if (!f.exists) return null;
      return JSON.parse(await f.text()) as PickListSnapshot;
    },
    async save(s) {
      const f = file();
      if (!f.exists) f.create();
      await f.write(JSON.stringify(s));
    },
    clear() {
      const f = file();
      if (f.exists) f.delete();
    },
  },
);

AppState.addEventListener('change', (s) => {
  if (s === 'active') void pickListStore.sync();
});

/** The options to show for a list: the built-ins with this doctor's changes. */
export function usePickList(list: PickListId, defaults: readonly PickOption[]): PickOption[] {
  useEffect(() => {
    void pickListStore.start();
  }, []);
  useSyncExternalStore(
    (cb) => pickListStore.subscribe(cb),
    () => pickListStore.snapshotVersion,
  );
  return effectivePickList(defaults, pickListStore.get(list));
}

// ---------------------------------------------------------------- "Add to my list" (DIG-107)

/** Phrase counts from this doctor's signed consults. Clinical words: wiped on sign-out. */
const statsFile = () => new File(Paths.document, 'phrase-stats.json');
let stats: PhraseStats | null = null;
let statsVersion = 0;
const statsListeners = new Set<() => void>();

function loadStats(): PhraseStats {
  if (stats) return stats;
  try {
    const f = statsFile();
    stats = f.exists ? (JSON.parse(f.textSync()) as PhraseStats) : emptyStats();
  } catch {
    stats = emptyStats();
  }
  return stats;
}

function setStats(next: PhraseStats): void {
  stats = next;
  statsVersion += 1;
  for (const l of statsListeners) l();
  try {
    const f = statsFile();
    if (!f.exists) f.create();
    f.write(JSON.stringify(next)).catch(() => undefined);
  } catch {
    // Counting is a nicety; a failed write only delays a suggestion.
  }
}

export const phraseStats = {
  /** After a consult is signed: counts its phrases per list. */
  record(visitId: string, texts: Partial<Record<PickListId, string[]>>): void {
    setStats(recordConsult(loadStats(), visitId, texts, new Date().toISOString()));
  },
  dismiss(list: PickListId, phrase: string): void {
    setStats(dismiss(loadStats(), list, phrase));
  },
  clear(): void {
    stats = emptyStats();
    statsVersion += 1;
    for (const l of statsListeners) l();
    try {
      const f = statsFile();
      if (f.exists) f.delete();
    } catch {
      // already gone
    }
  },
};

/** Phrases to offer as "Add to my list?" for a list, given what it shows now. */
export function useSuggestions(list: PickListId, current: readonly PickOption[]): string[] {
  useSyncExternalStore(
    (cb) => {
      statsListeners.add(cb);
      return () => statsListeners.delete(cb);
    },
    () => statsVersion,
  );
  return suggestionsFor(loadStats(), list, current);
}

/** Adds a phrase to the doctor's own list (from a suggestion). */
export async function addToMyList(
  list: PickListId,
  defaults: readonly PickOption[],
  current: readonly PickOption[],
  phrase: string,
): Promise<void> {
  const c = customFromList(list, defaults, [...current, { label: phrase, phrase }], new Date().toISOString());
  if (c.added.length > PICK_OWN_MAX) return;
  await pickListStore.set(list, { hidden: c.hidden, added: c.added, order: c.order });
}
