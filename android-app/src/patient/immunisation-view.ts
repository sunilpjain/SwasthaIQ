import {
  doseRows,
  immunisationLine,
  immunisationSummary,
  shortDate,
  type DoseRow,
  type DoseStatus,
  type ImmunisationRecord,
  type Sex,
} from '@swasthyaiq/shared';

/**
 * DIG-120: what the Immunisation card and screen show. The statuses come from shared code (IAP
 * schedule, fixed rules); this only orders and words them.
 */

export interface ImmunisationCard {
  /** "2 overdue · next due 14 Jan 2027"; null without a date of birth. */
  line: string | null;
  overdue: DoseRow[];
  attention: boolean;
}

export function immunisationCard(
  child: { sex: Sex; dateOfBirth: string | null },
  records: ImmunisationRecord[],
  today: string,
): ImmunisationCard {
  if (!child.dateOfBirth) return { line: null, overdue: [], attention: false };
  const rows = doseRows({ sex: child.sex, dateOfBirth: child.dateOfBirth }, records, today);
  const s = immunisationSummary(rows, today);
  return {
    line: immunisationLine(s, (d) => shortDate(d, true)),
    overdue: rows.filter((r) => r.status === 'overdue'),
    attention: s.overdue > 0,
  };
}

const ORDER: Record<DoseStatus, number> = { overdue: 0, due: 1, upcoming: 2, given: 3, 'not-needed': 4 };

export const STATUS_LABEL: Record<DoseStatus, string> = {
  overdue: 'Overdue',
  due: 'Due',
  upcoming: 'Upcoming',
  given: 'Given',
  'not-needed': 'Not needed',
};

/** Overdue first, then due, upcoming, given; schedule order inside each. */
export function sortedRows(rows: DoseRow[]): DoseRow[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => ORDER[a.r.status] - ORDER[b.r.status] || a.i - b.i)
    .map(({ r }) => r);
}

/** The line under a dose: "Given 12 Mar 2026 (elsewhere) · Brand X", "Due from 1 Oct 2026". */
export function doseDetail(r: DoseRow): string {
  if (r.record) {
    return [
      `Given ${shortDate(r.record.givenOn, true)}${r.record.elsewhere ? ' (elsewhere, approx.)' : ''}`,
      r.record.brand,
      r.record.batch ? `batch ${r.record.batch}` : null,
      r.record.source === 'scanned' ? 'from vaccination card' : null,
      r.record.replaces ? `corrected: ${r.record.reason}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (!r.dueOn) return 'Due 6 months after the first dose';
  const from = shortDate(r.dueOn, true);
  return r.status === 'upcoming' ? `Due from ${from}` : `${STATUS_LABEL[r.status]} · from ${from}`;
}
