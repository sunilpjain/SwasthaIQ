import type { AdminCell, AdminCellKind } from '@swasthyaiq/shared';

/** How a dashboard number or time reads on screen (the CSV keeps the raw value). */
export function formatCell(kind: AdminCellKind, v: AdminCell): string {
  if (v === null || v === '') return '—';
  switch (kind) {
    case 'number':
      return typeof v === 'number' ? v.toLocaleString('en-IN') : v;
    case 'percent':
      return `${typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : v}%`;
    case 'minutes':
      return `${typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : v} min`;
    case 'seconds':
      return `${typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 1 }) : v} s`;
    case 'inr':
      return typeof v === 'number'
        ? `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : v;
    case 'datetime':
      return new Date(String(v)).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    case 'day':
      return new Date(`${v}T00:00:00Z`).toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      });
    default:
      return String(v);
  }
}
