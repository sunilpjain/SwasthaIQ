import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type {
  AdminStats,
  AdminUserRow,
  OcrEngineConfig,
  OcrEngineSetting,
  QueueResetResult,
} from '@swasthyaiq/shared';
import { OCR_ENGINE_SETTINGS } from '@swasthyaiq/shared';
import { useAdmin } from './AdminContext';
import { loginActions, OCR_CHOICES, type LoginAction } from './controls';
import { formatCell } from './format';

type Result = { kind: 'ok' | 'error'; text: string } | null;

/**
 * DIG-76: control the test environment. Every action asks first, and the API writes each one to
 * the audit log.
 */
export default function ControlsPage() {
  return (
    <>
      <TestRound />
      <Engines />
      <Logins />
    </>
  );
}

function useAction() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const run = useCallback(async (work: () => Promise<string>) => {
    setBusy(true);
    setResult(null);
    try {
      setResult({ kind: 'ok', text: await work() });
    } catch (e) {
      setResult({ kind: 'error', text: e instanceof Error ? e.message : 'That did not work. Try again' });
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, result, run };
}

function ResultLine({ result }: { result: Result }) {
  if (!result) return null;
  return (
    <p
      className={result.kind === 'ok' ? 'notice' : 'error'}
      role={result.kind === 'error' ? 'alert' : 'status'}
    >
      {result.text}
    </p>
  );
}

/** A button that asks once more before it acts. */
function ConfirmButton({
  label,
  confirm,
  onConfirm,
  disabled,
  danger,
}: {
  label: string;
  confirm: ReactNode;
  onConfirm: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} disabled={disabled}>
        {label}
      </button>
    );
  }
  return (
    <span className="confirm">
      <span>{confirm}</span>
      <button
        type="button"
        className={danger ? 'danger' : 'primary'}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        Yes, {label.toLowerCase()}
      </button>
      <button type="button" onClick={() => setAsking(false)}>
        Cancel
      </button>
    </span>
  );
}

function TestRound() {
  const { get, send } = useAdmin();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const reset = useAction();
  const clear = useAction();
  const loadStats = useCallback(() => {
    get<AdminStats>('/admin/stats')
      .then(setStats)
      .catch(() => setStats(null));
  }, [get]);
  useEffect(loadStats, [loadStats]);
  const testVisits = stats?.testVisits ?? null;

  return (
    <section>
      <h2>Test round</h2>
      <div className="card control">
        <div>
          <strong>Reset queue</strong>
          <p className="muted small">
            Puts the 12 built-in patients back in today's queue as Waiting, with fresh times. Saved consults
            and patients the doctors added are kept.
          </p>
        </div>
        <ConfirmButton
          label="Reset queue"
          confirm="Put all 12 back to Waiting?"
          disabled={reset.busy}
          onConfirm={() =>
            void reset.run(async () => {
              const r = await send<QueueResetResult>('POST', '/admin/queue/reset');
              return `Queue reset: ${r.reset} patients are Waiting.`;
            })
          }
        />
        <ResultLine result={reset.result} />
      </div>
      <div className="card control">
        <div>
          <strong>Clear test visits</strong>
          <p className="muted small">
            Deletes every visit created during testing, signed or not, with its notes, prescriptions, photos
            and scans, plus all dictations and uploaded lab reports. The pre-loaded history and the patients
            themselves are kept. This can't be undone.
          </p>
          <p className="small">
            Test visits now: <strong>{testVisits === null ? '…' : formatCell('number', testVisits)}</strong>
          </p>
        </div>
        <ConfirmButton
          label="Clear test visits"
          danger
          confirm={`Delete ${testVisits ?? 'all'} test visit${testVisits === 1 ? '' : 's'} for good?`}
          disabled={clear.busy || !testVisits}
          onConfirm={() =>
            void clear.run(async () => {
              const r = await send<{ deleted: number }>('POST', '/admin/test-visits/clear');
              loadStats();
              return `Deleted ${r.deleted} test visit${r.deleted === 1 ? '' : 's'}.`;
            })
          }
        />
        <ResultLine result={clear.result} />
      </div>
    </section>
  );
}

function Engines() {
  const { get, send } = useAdmin();
  const [saved, setSaved] = useState<OcrEngineSetting | null>(null);
  const [choice, setChoice] = useState<OcrEngineSetting>('both');
  const save = useAction();
  useEffect(() => {
    get<OcrEngineConfig>('/admin/settings/ocr-engine')
      .then((c) => {
        setSaved(c.engine);
        setChoice(c.engine);
      })
      .catch(() => setSaved(null));
  }, [get]);

  return (
    <section>
      <h2>Engines</h2>
      <div className="card control">
        <div>
          <strong>Speech (dictation)</strong>
          <p className="muted small">
            Sarvam (saaras v4, India). Amazon Transcribe as a second engine to compare arrives with DIG-58;
            the switch appears here then.
          </p>
        </div>
      </div>
      <div className="card control">
        <div>
          <strong>Scanned pages</strong>
          <fieldset className="choices" disabled={saved === null || save.busy}>
            <legend className="muted small">Which engines read each scanned page</legend>
            {OCR_ENGINE_SETTINGS.map((e) => (
              <label key={e} className="choice">
                <input
                  type="radio"
                  name="ocr"
                  value={e}
                  checked={choice === e}
                  onChange={() => setChoice(e)}
                />
                <span>
                  {OCR_CHOICES[e].label}
                  <span className="muted small"> · {OCR_CHOICES[e].hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
        <button
          type="button"
          className="primary"
          disabled={saved === null || choice === saved || save.busy}
          onClick={() =>
            void save.run(async () => {
              const c = await send<OcrEngineConfig>('PUT', '/admin/settings/ocr-engine', { engine: choice });
              setSaved(c.engine);
              return `Saved: ${OCR_CHOICES[c.engine].label}. New scans use it from now.`;
            })
          }
        >
          Save
        </button>
        <ResultLine result={save.result} />
      </div>
    </section>
  );
}

function Logins() {
  const { get, send, user } = useAdmin();
  const [users, setUsers] = useState<AdminUserRow[] | null>(null);
  const act = useAction();
  const load = useCallback(() => {
    get<AdminUserRow[]>('/admin/users')
      .then(setUsers)
      .catch(() => setUsers(null));
  }, [get]);
  useEffect(load, [load]);

  function perform(u: AdminUserRow, a: LoginAction) {
    void act.run(async () => {
      const path = `/admin/users/${encodeURIComponent(u.username)}`;
      if (a.id === 'sign-out') await send('POST', `${path}/sign-out`);
      else await send('PUT', `${path}/enabled`, { enabled: a.id === 'turn-on' });
      load();
      return a.done(u.display_name);
    });
  }

  return (
    <section>
      <h2>Logins</h2>
      <p className="muted small">
        Turning a login off also signs its phones out. Keep the Play review account off when no Google review
        is running.
      </p>
      <ResultLine result={act.result} />
      {users ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>User ID</th>
                <th>Status</th>
                <th>Last remote sign-out</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.username}>
                  <td>
                    {u.display_name}
                    {u.is_reviewer ? <span className="muted small"> (Play review)</span> : null}
                  </td>
                  <td>
                    <code>{u.username}</code>
                  </td>
                  <td>{u.enabled ? 'On' : <span className="warn">Off</span>}</td>
                  <td>{formatCell('datetime', u.revoked_at)}</td>
                  <td className="actions">
                    {u.username === user.username ? (
                      <span className="muted small">This login</span>
                    ) : (
                      loginActions(u).map((a) => (
                        <ConfirmButton
                          key={a.id}
                          label={a.label}
                          confirm={a.confirm(u.display_name)}
                          danger={a.id !== 'turn-on'}
                          disabled={act.busy}
                          onConfirm={() => perform(u, a)}
                        />
                      ))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">Loading…</p>
      )}
    </section>
  );
}
