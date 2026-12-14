import { shortDate, type MilestoneProgress } from '@swasthyaiq/shared';

/** Digits typed into a date box, shown as DD/MM/YYYY while typing ("0212" → "02/12"). */
export function typedDate(text: string): string {
  const d = text.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}

/** "02/12/2026" → "2026-12-02"; null unless it is a real date. */
export function isoFromTyped(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== iso ? null : iso;
}

/**
 * What a milestone row says. `thisVisit` is true when it is marked reached in this note.
 * Amber only for "behind" (fixed rule in shared/src/note/recovery.ts); it never blocks.
 */
export function milestoneStatus(
  m: MilestoneProgress,
  thisVisit: boolean,
): { text: string; tone: 'done' | 'behind' | 'upcoming' } {
  if (thisVisit) return { text: 'Reached at this visit', tone: 'done' };
  if (m.reachedOn) return { text: `Reached ${shortDate(m.reachedOn)}`, tone: 'done' };
  if (m.state === 'behind') return { text: `Behind · expected by week ${m.week}`, tone: 'behind' };
  return { text: `By week ${m.week} · ${shortDate(m.due)}`, tone: 'upcoming' };
}
