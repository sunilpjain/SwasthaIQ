import type { CrashReport, CrashReportBatch } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { CRASH_KEEP_MAX, CrashReporter, freezeGap } from './crash-reporter';

class MemoryStore {
  list: CrashReport[] = [];
  load() {
    return [...this.list];
  }
  save(r: CrashReport[]) {
    this.list = [...r];
  }
}

let n = 0;
const make = (send: (b: CrashReportBatch) => Promise<unknown>, store = new MemoryStore()) =>
  new CrashReporter(
    store,
    send,
    () => ({ screen: '/consult', appVersion: '0.1.0 · dev · a1b2c3d4', sessionId: 's1' }),
    () => `id-${n++}`,
    () => new Date('2026-12-14T06:00:00.000Z'),
  );

describe('crash reporting on the phone (DIG-45)', () => {
  it('records a scrubbed report with the screen, version and session', () => {
    const store = new MemoryStore();
    const r = make(async () => undefined, store).record('crash', new TypeError("Cannot read 'Asha Patil'"));
    expect(r).toMatchObject({
      kind: 'crash',
      name: 'TypeError',
      message: 'Cannot read "…"',
      screen: '/consult',
      sessionId: 's1',
    });
    expect(store.list).toHaveLength(1);
  });

  it('records a freeze with its length', () => {
    const r = make(async () => undefined).record('freeze', null, { freezeMs: 7234.6 });
    expect(r).toMatchObject({ kind: 'freeze', name: 'Freeze', freezeMs: 7235 });
  });

  it('keeps reports while offline and sends them later, in batches of 20', async () => {
    let online = false;
    const sent: number[] = [];
    const store = new MemoryStore();
    const c = make(async (b) => {
      if (!online) throw new ApiError(0, 'network', 'offline');
      sent.push(b.reports.length);
    }, store);
    for (let i = 0; i < 25; i++) c.record('error', new Error('x'));
    await c.flush();
    expect(store.list).toHaveLength(25);
    online = true;
    await c.flush();
    expect(sent).toEqual([20, 5]);
    expect(store.list).toHaveLength(0);
  });

  it('drops a batch the server refuses, and keeps at most 50 on the phone', async () => {
    const store = new MemoryStore();
    const c = make(async () => {
      throw new ApiError(400, 'invalid_body', 'bad');
    }, store);
    for (let i = 0; i < CRASH_KEEP_MAX + 5; i++) c.record('error', new Error('x'));
    expect(store.list).toHaveLength(CRASH_KEEP_MAX);
    await c.flush();
    expect(store.list).toHaveLength(0);
  });

  it('measures a freeze as the delay beyond the expected tick', () => {
    expect(freezeGap(1000, 2000, 1000)).toBe(0);
    expect(freezeGap(1000, 8000, 1000)).toBe(6000);
  });
});
