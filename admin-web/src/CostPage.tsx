import { useCallback, useEffect, useState } from 'react';
import type { CostRate } from '@swasthyaiq/shared';
import { useAdmin } from './AdminContext';
import { priceLabel, rateChanges } from './costRates';
import { formatCell } from './format';
import ViewPage from './ViewPage';

/** DIG-77: spend by item and per consult, and the rate table that prices it. */
export default function CostPage() {
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <>
      <ViewPage view="cost" reloadKey={reloadKey} />
      <Rates onSaved={() => setReloadKey((k) => k + 1)} />
    </>
  );
}

function Rates({ onSaved }: { onSaved: () => void }) {
  const { get, send } = useAdmin();
  const [rates, setRates] = useState<CostRate[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(() => {
    get<CostRate[]>('/admin/cost-rates')
      .then((r) => {
        setRates(r);
        setDrafts({});
      })
      .catch((e: unknown) =>
        setResult({ kind: 'error', text: e instanceof Error ? e.message : 'Could not load the rates' }),
      );
  }, [get]);
  useEffect(load, [load]);

  if (!rates) return null;
  const { update, error } = rateChanges(rates, drafts);

  async function save() {
    if (!update) return;
    setBusy(true);
    setResult(null);
    try {
      const saved = await send<CostRate[]>('PUT', '/admin/cost-rates', update);
      setRates(saved);
      setDrafts({});
      setResult({
        kind: 'ok',
        text: `Saved ${update.rates.length} rate${update.rates.length === 1 ? '' : 's'}.`,
      });
      onSaved();
    } catch (e) {
      setResult({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="table-head">
        <h2>Rates</h2>
        <span className="confirm">
          {update ? (
            <button type="button" onClick={() => setDrafts({})} disabled={busy}>
              Undo changes
            </button>
          ) : null}
          <button
            type="button"
            className="primary"
            onClick={() => void save()}
            disabled={!update || !!error || busy}
          >
            Save rates
          </button>
        </span>
      </div>
      <p className="muted small">
        List prices to start with. Change them when a bill shows a different price; the views above re-price
        at once, for any period. Each change is written to the audit log.
      </p>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {result ? (
        <p
          className={result.kind === 'ok' ? 'notice' : 'error'}
          role={result.kind === 'ok' ? 'status' : 'alert'}
        >
          {result.text}
        </p>
      ) : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Price</th>
              <th>Per</th>
              <th>Last changed</th>
            </tr>
          </thead>
          <tbody>
            {rates.map((r) => (
              <tr key={r.id}>
                <td>
                  <label htmlFor={`rate-${r.id}`}>{r.label}</label>
                </td>
                <td className="num">
                  <input
                    id={`rate-${r.id}`}
                    className="rate"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={drafts[r.id] ?? String(r.price)}
                    onChange={(e) => setDrafts({ ...drafts, [r.id]: e.target.value })}
                  />
                </td>
                <td>{priceLabel(r)}</td>
                <td className="muted small">
                  {r.updatedBy ? `${r.updatedBy}, ${formatCell('datetime', r.updatedAt)}` : 'Starting value'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
