import type { Specialty, Trend, VisitDetail, VisitSummary } from '@swasthyaiq/shared';
import { doctorLabel, shortDate } from './summary-view';

/** DIG-49 helpers for the timeline, the visit record and trends. Pure, so they are tested. */

const SPECIALTY: Record<Specialty, string> = { gastro: 'Surgical gastro', eye: 'Ophthalmology' };

/** "You", or "By Dr. Saiyam · Surgical gastro" for the other doctor's visit. */
export function visitTag(
  v: Pick<VisitSummary, 'doctorId' | 'doctorName' | 'doctorSpecialty'>,
  myUserId: string | null,
): string {
  if (v.doctorId === myUserId) return 'You';
  const who = doctorLabel(v.doctorId, v.doctorName, myUserId);
  return `By ${who}${v.doctorSpecialty ? ` · ${SPECIALTY[v.doctorSpecialty]}` : ''}`;
}

/** The doctors who have visits for this patient, for the timeline filter. */
export function timelineDoctors(
  visits: VisitSummary[],
  myUserId: string | null,
): { id: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const v of visits) {
    if (!seen.has(v.doctorId)) seen.set(v.doctorId, doctorLabel(v.doctorId, v.doctorName, myUserId));
  }
  return [...seen].map(([id, label]) => ({ id, label }));
}

/** Newest first, optionally one doctor's. */
export function filterTimeline(visits: VisitSummary[], doctorId: string | null): VisitSummary[] {
  return visits
    .filter((v) => !doctorId || v.doctorId === doctorId)
    .sort((a, b) => b.visitDate.localeCompare(a.visitDate));
}

/** "Version 2 of 3 · read-only" / "Version 2 (latest)" / "Draft". */
export function versionLine(v: Pick<VisitDetail, 'status' | 'version' | 'latestVersion'>): string {
  if (v.status === 'draft') return 'Draft — not signed';
  if (v.version < v.latestVersion)
    return `Version ${v.version} of ${v.latestVersion} · earlier version, read-only`;
  return v.latestVersion > 1 ? `Version ${v.version} (latest)` : 'Version 1';
}

/** One row of the amendments list: "v2 · 28 Nov · Dr. Saiyam · Same-day edit". */
export function amendmentLine(
  a: { version: number; createdAt: string; amendedBy: string; amendedByName: string; reason: string },
  myUserId: string | null,
): string {
  return `v${a.version} · ${shortDate(a.createdAt.slice(0, 10), true)} · ${doctorLabel(a.amendedBy, a.amendedByName, myUserId)} · ${a.reason}`;
}

export interface TrendBar {
  key: string;
  date: string;
  series: string;
  text: string;
  /** 0–1 of the chart height; null when the value is not a number. */
  height: number | null;
  high: boolean;
}

/** Bars for a simple chart: each numeric value as a share of the largest (and of the range top). */
export function trendBars(t: Trend): TrendBar[] {
  const nums = t.points.map((p) => p.value).filter((x): x is number => x !== null);
  const refTop = Number.parseFloat((t.refRange ?? '').split(/[–-]/)[1] ?? '');
  const max = Math.max(...nums, Number.isFinite(refTop) ? refTop : 0, 1);
  return t.points.map((p, i) => ({
    key: `${p.date}-${p.series}-${i}`,
    date: shortDate(p.date),
    series: p.series,
    text: p.text,
    height: p.value === null ? null : Math.max(0.04, p.value / max),
    high: p.flag === 'H',
  }));
}

/** Where the reference range's upper limit sits on the chart (0–1), if it has one. */
export function refLine(t: Trend): number | null {
  const top = Number.parseFloat((t.refRange ?? '').split(/[–-]/)[1] ?? '');
  if (!Number.isFinite(top)) return null;
  const nums = t.points.map((p) => p.value).filter((x): x is number => x !== null);
  return top / Math.max(...nums, top, 1);
}
