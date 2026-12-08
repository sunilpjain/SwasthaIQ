import { useEffect, useState } from 'react';
import type { AdminUserRow } from '@swasthyaiq/shared';
import { useAdmin } from './AdminContext';
import { istDay, matchingPreset, PRESETS, presetRange, rangeLabel } from './filters';

/** DIG-74: date range and doctor, shared by every view (kept in the page address). */
export default function FilterBar() {
  const { filters, setFilters, get } = useAdmin();
  const [doctors, setDoctors] = useState<AdminUserRow[]>([]);
  const now = new Date();
  const today = istDay(now);
  const preset = matchingPreset(filters, now);

  useEffect(() => {
    get<AdminUserRow[]>('/admin/users')
      .then((rows) => setDoctors(rows.filter((r) => r.role === 'doctor')))
      .catch(() => setDoctors([]));
  }, [get]);

  return (
    <section className="filters" aria-label="Filters">
      <div className="presets" role="group" aria-label="Date range">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={preset === p.id ? 'chip selected' : 'chip'}
            aria-pressed={preset === p.id}
            onClick={() => setFilters({ ...filters, ...presetRange(p.id, now) })}
          >
            {p.label}
          </button>
        ))}
      </div>
      <label>
        From
        <input
          type="date"
          value={filters.from}
          max={today}
          onChange={(e) => e.target.value && setFilters({ ...filters, from: e.target.value })}
        />
      </label>
      <label>
        To
        <input
          type="date"
          value={filters.to}
          max={today}
          onChange={(e) => e.target.value && setFilters({ ...filters, to: e.target.value })}
        />
      </label>
      <label>
        Doctor
        <select
          value={filters.doctor ?? ''}
          onChange={(e) => setFilters({ ...filters, doctor: e.target.value || null })}
        >
          <option value="">All doctors</option>
          {doctors.map((d) => (
            <option key={d.username} value={d.username}>
              {d.display_name}
              {d.is_reviewer ? ' (Play review)' : ''}
            </option>
          ))}
          {filters.doctor && !doctors.some((d) => d.username === filters.doctor) ? (
            <option value={filters.doctor}>{filters.doctor}</option>
          ) : null}
        </select>
      </label>
      <span className="muted range">{rangeLabel(filters)} · IST</span>
    </section>
  );
}
