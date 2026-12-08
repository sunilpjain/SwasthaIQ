import { useEffect, useState } from 'react';
import type { AdminStats, AdminUserRow } from '@swasthyaiq/shared';
import { useAdmin } from './AdminContext';

type Load<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; message: string };

function useLoad<T>(path: string): Load<T> {
  const { get } = useAdmin();
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    get<T>(path)
      .then((data) => live && setState({ status: 'ready', data }))
      .catch(
        (e: unknown) =>
          live && setState({ status: 'error', message: e instanceof Error ? e.message : 'Could not load' }),
      );
    return () => {
      live = false;
    };
  }, [get, path]);
  return state;
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/**
 * DIG-74: the first view. Whole-database totals and the logins. The filtered views (activity,
 * capture modes, engines, cost, feedback, audit, CSV) come with DIG-75.
 */
export default function OverviewPage() {
  const stats = useLoad<AdminStats>('/admin/stats');
  const users = useLoad<AdminUserRow[]>('/admin/users');

  return (
    <>
      <section>
        <h2>Totals</h2>
        <p className="muted small">
          All time, all doctors. Filtered views arrive with the dashboard views (DIG-75).
        </p>
        {stats.status === 'ready' ? (
          <div className="tiles">
            <Tile label="Patients" value={stats.data.patients} />
            <Tile label="Visits" value={stats.data.visits} />
            <Tile label="Test visits" value={stats.data.testVisits} hint="Created during testing" />
            <Tile label="Audit entries" value={stats.data.auditEntries} />
          </div>
        ) : (
          <Status load={stats} />
        )}
      </section>

      <section>
        <h2>Logins</h2>
        {users.status === 'ready' ? (
          <table>
            <thead>
              <tr>
                <th>User ID</th>
                <th>Name</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last remote sign-out</th>
              </tr>
            </thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.username}>
                  <td>
                    <code>{u.username}</code>
                  </td>
                  <td>{u.display_name}</td>
                  <td>{u.is_reviewer ? 'Doctor (Play review)' : u.role === 'admin' ? 'Admin' : 'Doctor'}</td>
                  <td>{u.enabled ? 'Enabled' : <span className="warn">Disabled</span>}</td>
                  <td>{u.revoked_at ? fmtTime(u.revoked_at) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Status load={users} />
        )}
      </section>
    </>
  );
}

function Tile({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="card tile">
      <div className="tile-value">{value.toLocaleString('en-IN')}</div>
      <div className="tile-label">{label}</div>
      {hint ? <div className="muted small">{hint}</div> : null}
    </div>
  );
}

function Status({ load }: { load: Load<unknown> }) {
  if (load.status === 'error')
    return (
      <p className="error" role="alert">
        {load.message}
      </p>
    );
  return <p className="muted">Loading…</p>;
}
