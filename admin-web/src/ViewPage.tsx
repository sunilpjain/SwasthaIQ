import { useEffect, useState, type FormEvent } from 'react';
import type { AdminTable, AdminView, AdminViewData } from '@swasthyaiq/shared';
import { useAdmin } from './AdminContext';
import { csvFileName, toCsv } from './csv';
import { formatCell } from './format';

type Load =
  { status: 'loading' } | { status: 'ready'; data: AdminViewData } | { status: 'error'; message: string };

/** DIG-75: one dashboard view: headline numbers, notes and tables, each table with CSV export. */
export default function ViewPage({
  view,
  patient,
  onPatient,
  reloadKey = 0,
}: {
  view: AdminView;
  patient?: string | null;
  onPatient?: (token: string | null) => void;
  /** Bump to load again after a change elsewhere on the page (DIG-77 rates). */
  reloadKey?: number;
}) {
  const { get, filters } = useAdmin();
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    setLoad({ status: 'loading' });
    const q = new URLSearchParams({ from: filters.from, to: filters.to });
    if (filters.doctor) q.set('doctor', filters.doctor);
    if (patient) q.set('patient', patient);
    get<AdminViewData>(`/admin/views/${view}?${q.toString()}`)
      .then((data) => live && setLoad({ status: 'ready', data }))
      .catch(
        (e: unknown) =>
          live && setLoad({ status: 'error', message: e instanceof Error ? e.message : 'Could not load' }),
      );
    return () => {
      live = false;
    };
  }, [get, view, filters, patient, reloadKey]);

  return (
    <>
      {onPatient ? <PatientFilter value={patient ?? null} onChange={onPatient} /> : null}
      {load.status === 'loading' ? <p className="muted">Loading…</p> : null}
      {load.status === 'error' ? (
        <p className="error" role="alert">
          {load.message}
        </p>
      ) : null}
      {load.status === 'ready' ? <ViewBody data={load.data} /> : null}
    </>
  );
}

function ViewBody({ data }: { data: AdminViewData }) {
  return (
    <>
      {data.tiles.length ? (
        <div className="tiles">
          {data.tiles.map((t) => (
            <div key={t.label} className="card tile">
              <div className="tile-value">{formatCell(t.kind, t.value)}</div>
              <div className="tile-label">{t.label}</div>
              {t.hint ? <div className="muted small">{t.hint}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
      {data.notes.map((n) => (
        <p key={n} className="notice small">
          {n}
        </p>
      ))}
      {data.tables.map((t) => (
        <TableCard key={t.id} table={t} data={data} />
      ))}
    </>
  );
}

function TableCard({ table, data }: { table: AdminTable; data: AdminViewData }) {
  function download() {
    const blob = new Blob([toCsv(table)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = csvFileName(data.view, table.id, data);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section>
      <div className="table-head">
        <h2>{table.title}</h2>
        <button type="button" onClick={download} disabled={!table.rows.length}>
          Download CSV
        </button>
      </div>
      {table.note ? <p className="muted small">{table.note}</p> : null}
      {table.rows.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th
                    key={c.key}
                    className={c.kind === 'text' || c.kind === 'datetime' || c.kind === 'day' ? '' : 'num'}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {table.columns.map((c) => (
                    <td
                      key={c.key}
                      className={c.kind === 'text' || c.kind === 'datetime' || c.kind === 'day' ? '' : 'num'}
                    >
                      {formatCell(c.kind, r[c.key] ?? null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">Nothing in this range.</p>
      )}
    </section>
  );
}

/** Audit log only: narrow to one patient by token (G1, E3, N2…). */
function PatientFilter({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  function submit(e: FormEvent) {
    e.preventDefault();
    onChange(text.trim().toUpperCase() || null);
  }
  return (
    <form className="filters patient-filter" onSubmit={submit}>
      <label>
        Patient token
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. G1"
          maxLength={6}
          spellCheck={false}
        />
      </label>
      <button type="submit">Apply</button>
      {value ? (
        <button type="button" onClick={() => onChange(null)}>
          Clear
        </button>
      ) : null}
      <span className="muted small">Saves on this patient, their visits, reports and photos.</span>
    </form>
  );
}
