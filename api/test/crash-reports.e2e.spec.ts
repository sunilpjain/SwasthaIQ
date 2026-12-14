import request from 'supertest';
import { randomUUID } from 'node:crypto';
import type { AdminViewData } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';

// DIG-45: our own crash reporting. Synthetic text only.
describe('crash reports (DIG-45)', () => {
  let t: TestApp;
  let saiyam: string;
  let admin: string;
  const http = () => request(t.app.getHttpServer());
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const s1 = randomUUID();
  const s2 = randomUUID();
  const report = (o: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    kind: 'crash',
    at: new Date().toISOString(),
    sessionId: s1,
    screen: '/consult',
    appVersion: '0.1.0 · dev · a1b2c3d4',
    name: 'TypeError',
    message: 'Cannot read property of undefined',
    frames: ['render (index.android.bundle:1:23456)'],
    ...o,
  });
  const send = (reports: object[], token = saiyam) =>
    http().post('/crash-reports').set('Authorization', `Bearer ${token}`).send({ reports });

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('stores reports scrubbed again on the server, and a resent report once', async () => {
    const r = report({ message: "Cannot read 'Asha Patil' 9876543210" });
    expect((await send([r]).expect(202)).body).toEqual({ recorded: 1 });
    expect((await send([r]).expect(202)).body).toEqual({ recorded: 0 });
    const row = await t.db
      .selectFrom('crash_reports')
      .selectAll()
      .where('id', '=', r.id)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      source: 'app',
      kind: 'crash',
      message: 'Cannot read "…" #',
      frames: ['render (index.android.bundle:1:23456)'],
      screen: '/consult',
    });
  });

  it('refuses bad reports and the admin role', async () => {
    await send([report({ id: 'x' })]).expect(400);
    await send([report({ kind: 'oops' })]).expect(400);
    await send([report({ frames: 'x' })]).expect(400);
    await send(Array.from({ length: 21 }, () => report())).expect(400);
    await send([report()], admin).expect(403);
  });

  it('shows the crash-free session rate, crashes and freezes on the Errors tab', async () => {
    const at = new Date().toISOString();
    await http()
      .post('/usage-events')
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ events: [1, 2, 3, 4].map(() => ({ type: 'app.session', at })) })
      .expect(202);
    await send([
      report({ sessionId: s2 }),
      report({ kind: 'freeze', name: 'Freeze', message: '', frames: [], freezeMs: 7200 }),
    ]).expect(202);
    const v = (
      await http()
        .get('/admin/views/errors')
        .query({ from: today, to: today })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200)
    ).body as AdminViewData;
    const tile = (label: string) => v.tiles.find((x) => x.label === label)?.value;
    // 4 sessions, 2 with a crash (s1, s2): 50% crash-free.
    expect(tile('Crash-free sessions')).toBe(50);
    expect(tile('Crashes')).toBe(2);
    expect(tile('Freezes')).toBe(1);
    const rows = v.tables.find((x) => x.id === 'crashes')!.rows;
    expect(rows).toHaveLength(3);
    expect(rows).toContainEqual(
      expect.objectContaining({ kind: 'Freeze', seconds: 7.2, screen: '/consult' }),
    );
  });
});

describe('app error events (DIG-45 fix)', () => {
  it('stores "app.error" from the phone once-prefixed, so the Errors tab shows it', async () => {
    const t = await startApp();
    try {
      const token = await t.tokenFor('saiyam');
      await request(t.app.getHttpServer())
        .post('/usage-events')
        .set('Authorization', `Bearer ${token}`)
        .send({
          events: [
            { type: 'app.error', code: 'SIGN-NET', screen: 'consult', at: new Date().toISOString() },
            { type: 'pdf.viewed', at: new Date().toISOString() },
          ],
        })
        .expect(202);
      const types = (await t.db.selectFrom('usage_events').select('event_type').execute()).map(
        (r) => r.event_type,
      );
      expect(types.sort()).toEqual(['app.error', 'app.pdf.viewed']);
    } finally {
      await t.app.close();
      await t.db.destroy();
    }
  });
});
