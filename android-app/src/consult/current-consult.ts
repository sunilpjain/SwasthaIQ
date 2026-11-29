import { useSyncExternalStore } from 'react';

/**
 * The consult open on this phone (DIG-102): the Consult tab (history and examination) and the
 * Rx tab ("Orders & Rx") work on the same patient and draft. Opening either with a patient id
 * makes it current; the other tab follows.
 */
export interface CurrentConsult {
  patientId: string;
  /** Set when a signed visit is being edited (DIG-97). */
  editVisitId: string | null;
}

let current: CurrentConsult | null = null;
const listeners = new Set<() => void>();

export function setCurrentConsult(c: CurrentConsult | null): void {
  if (c?.patientId === current?.patientId && c?.editVisitId === current?.editVisitId) return;
  current = c;
  for (const l of listeners) l();
}

export function getCurrentConsult(): CurrentConsult | null {
  return current;
}

export function useCurrentConsult(): CurrentConsult | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
