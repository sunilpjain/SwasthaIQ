/**
 * DIG-74: the date range and doctor filters every dashboard view shares. They live in the page
 * address (?from=2026-12-01&to=2026-12-07&doctor=saiyam), so a reload or a copied link keeps
 * them. Dates are clinic days in IST.
 */
export interface Filters {
  /** First IST day, YYYY-MM-DD. */
  from: string;
  /** Last IST day (inclusive), YYYY-MM-DD. */
  to: string;
  /** A doctor's username, or null for all doctors. */
  doctor: string | null;
}

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME_RE = /^[a-z0-9._-]{1,64}$/;
/** A wider range is cut to this many days, ending on `to`. */
export const MAX_RANGE_DAYS = 366;

export const PRESETS = [
  { id: 'today', label: 'Today', days: 1 },
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  /** DIG-77: from the 1st of this month (IST), for the cost check. */
  { id: 'month', label: 'This month', days: null },
] as const;
export type PresetId = (typeof PRESETS)[number]['id'];

/** The IST calendar day of `now`, as YYYY-MM-DD. */
export function istDay(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

function isRealDay(s: string | null): s is string {
  if (!s || !DATE_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The range a preset stands for, ending today (IST). */
export function presetRange(id: PresetId, now: Date): { from: string; to: string } {
  const days = PRESETS.find((p) => p.id === id)!.days;
  const to = istDay(now);
  if (days === null) return { from: `${to.slice(0, 8)}01`, to };
  return { from: addDays(to, -(days - 1)), to };
}

/** Which preset the range matches, if any (for highlighting the button). */
export function matchingPreset(f: Pick<Filters, 'from' | 'to'>, now: Date): PresetId | null {
  for (const p of PRESETS) {
    const r = presetRange(p.id, now);
    if (r.from === f.from && r.to === f.to) return p.id;
  }
  return null;
}

/** Default: the last 7 days, all doctors. */
export function defaultFilters(now: Date): Filters {
  return { ...presetRange('7d', now), doctor: null };
}

/**
 * Reads the filters from a query string. Anything missing or invalid falls back to the default;
 * days after today are cut to today, a reversed range is swapped, and a very long one is cut.
 */
export function parseFilters(search: string, now: Date): Filters {
  const q = new URLSearchParams(search);
  const d = defaultFilters(now);
  const today = d.to;
  let to = isRealDay(q.get('to')) ? q.get('to')! : d.to;
  let from = isRealDay(q.get('from')) ? q.get('from')! : addDays(to, -6);
  if (to > today) to = today;
  if (from > today) from = today;
  if (from > to) [from, to] = [to, from];
  if (daysBetween(from, to) >= MAX_RANGE_DAYS) from = addDays(to, -(MAX_RANGE_DAYS - 1));
  const doctor = q.get('doctor')?.toLowerCase() ?? '';
  return { from, to, doctor: USERNAME_RE.test(doctor) ? doctor : null };
}

/** Writes the filters into a query string, keeping any other parameters (such as the view). */
export function withFilters(search: string, f: Filters): string {
  const q = new URLSearchParams(search);
  q.set('from', f.from);
  q.set('to', f.to);
  if (f.doctor) q.set('doctor', f.doctor);
  else q.delete('doctor');
  return `?${q.toString()}`;
}

/** The range as UTC instants for API queries: [start of `from` IST, start of the day after `to` IST). */
export function rangeInstants(f: Pick<Filters, 'from' | 'to'>): { since: string; until: string } {
  const start = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - IST_OFFSET_MS).toISOString();
  return { since: start(f.from), until: start(addDays(f.to, 1)) };
}

/** "1 Dec – 7 Dec 2026", or "8 Dec 2026" for one day. */
export function rangeLabel(f: Pick<Filters, 'from' | 'to'>): string {
  const fmt = (day: string, year: boolean) =>
    new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      ...(year ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    });
  if (f.from === f.to) return fmt(f.to, true);
  return `${fmt(f.from, f.from.slice(0, 4) !== f.to.slice(0, 4))} – ${fmt(f.to, true)}`;
}
