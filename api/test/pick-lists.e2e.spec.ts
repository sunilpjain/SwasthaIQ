import request from 'supertest';
import type { AdminViewData, PickListCustom } from '@swasthyaiq/shared';
import { logger } from '../src/logging/logger';
import { startApp, type TestApp } from './helpers';

// DIG-107: each doctor's own tap-to-add lists.
describe("doctors' own tap-to-add lists (DIG-107)", () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let admin: string;
  const http = () => request(t.app.getHttpServer());
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const put = (list: string, body: object, token = saiyam) =>
    http().put(`/me/pick-lists/${list}`).set('Authorization', `Bearer ${token}`).send(body);
  const get = async (token = saiyam) =>
    (await http().get('/me/pick-lists').set('Authorization', `Bearer ${token}`).expect(200))
      .body as PickListCustom[];
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 10, 9, minutes)).toISOString();

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('starts empty, saves a change per doctor, audited, option text never logged', async () => {
    expect(await get()).toEqual([]);
    const info = jest.spyOn(logger, 'info');
    const res = await put('complaints', {
      hidden: ['Nausea'],
      added: ['  Post-prandial fullness  '],
      order: ['Post-prandial fullness', 'Abdominal pain'],
      updatedAt: at(0),
    }).expect(200);
    expect(res.body).toEqual({
      list: 'complaints',
      hidden: ['Nausea'],
      added: ['Post-prandial fullness'],
      order: ['Post-prandial fullness', 'Abdominal pain'],
      updatedAt: at(0),
    });
    expect(JSON.stringify(info.mock.calls)).not.toContain('Post-prandial');
    info.mockRestore();
    expect(await get()).toHaveLength(1);
    expect(await get(samradnyee)).toEqual([]);
    const audit = await t.db
      .selectFrom('audit_log')
      .select('action')
      .where('action', '=', 'pick_list.update')
      .execute();
    expect(audit).toHaveLength(1);
  });

  it('keeps the newest change when an older one arrives late, and restores with empty lists', async () => {
    const late = await put('complaints', {
      hidden: [],
      added: ['Old idea'],
      order: [],
      updatedAt: at(-5),
    }).expect(200);
    expect(late.body).toMatchObject({ added: ['Post-prandial fullness'], updatedAt: at(0) });
    const restored = await put('complaints', { hidden: [], added: [], order: [], updatedAt: at(5) }).expect(
      200,
    );
    expect(restored.body).toMatchObject({ hidden: [], added: [], order: [] });
  });

  it('refuses unknown lists, bad options and the admin role', async () => {
    const ok = { hidden: [], added: [], order: [], updatedAt: at(10) };
    await put('printers', ok).expect(400);
    await put('duration', { ...ok, added: ['x'.repeat(81)] }).expect(400);
    await put('duration', { ...ok, added: ['2 days', '2 DAYS'] }).expect(400);
    await put('duration', { ...ok, added: ['a\nb'] }).expect(400);
    await put('duration', { ...ok, added: Array.from({ length: 41 }, (_, i) => `o${i}`) }).expect(400);
    await put('duration', { ...ok, updatedAt: 'soon' }).expect(400);
    await put('duration', { ...ok, added: [3] }).expect(400);
    await put('duration', ok, admin).expect(403);
  });

  it('caps a phone clock far in the future', async () => {
    const res = await put('rx_timing', {
      hidden: [],
      added: ['at bedtime'],
      order: [],
      updatedAt: '2030-01-01T00:00:00Z',
    }).expect(200);
    expect(Date.parse((res.body as PickListCustom).updatedAt)).toBeLessThan(Date.now() + 25 * 3600 * 1000);
  });

  it('shows each doctor’s added and removed options to the admin', async () => {
    await put('pa_findings', {
      hidden: ['Ascites'],
      added: ['Rebound tenderness'],
      order: [],
      updatedAt: at(20),
    }).expect(200);
    const v = (
      await http()
        .get('/admin/views/feedback')
        .query({ from: today, to: today })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200)
    ).body as AdminViewData;
    expect(v.tables.find((x) => x.id === 'pick-lists')!.rows).toEqual([
      expect.objectContaining({
        doctor: 'Dr. Saiyam Shah',
        list: 'P/A findings',
        added: 'Rebound tenderness',
        removed: 'Ascites',
      }),
      expect.objectContaining({
        doctor: 'Dr. Saiyam Shah',
        list: 'Rx timing',
        added: 'at bedtime',
        removed: null,
      }),
    ]);
  });
});
