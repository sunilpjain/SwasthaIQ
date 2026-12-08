import type { AdminCell, AdminTable } from '@swasthyaiq/shared';

/**
 * DIG-75: CSV export of a dashboard table. Numbers stay as numbers; times stay ISO (UTC) so a
 * spreadsheet can sort them. A cell that starts like a formula (= + - @) is prefixed with ' so a
 * spreadsheet shows it as text instead of running it.
 */
function cell(v: AdminCell): string {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(table: Pick<AdminTable, 'columns' | 'rows'>): string {
  const lines = [table.columns.map((c) => cell(c.label)).join(',')];
  for (const row of table.rows) lines.push(table.columns.map((c) => cell(row[c.key] ?? null)).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** e.g. swasthyaiq-activity-by-day-2026-12-01_2026-12-07-saiyam.csv */
export function csvFileName(
  view: string,
  tableId: string,
  f: { from: string; to: string; doctor: string | null; patient?: string | null },
): string {
  const parts = ['swasthyaiq', view, tableId, `${f.from}_${f.to}`];
  if (f.doctor) parts.push(f.doctor);
  if (f.patient) parts.push(f.patient);
  return `${parts.join('-').replace(/[^A-Za-z0-9_.-]/g, '')}.csv`;
}
