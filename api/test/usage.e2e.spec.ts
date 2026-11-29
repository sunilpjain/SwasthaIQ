import request from 'supertest';
import type { UsageRow } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

describe('usage events (DIG-42)', () => {
  let t: TestApp;
  let saiyam: string;
  let admin: string;
  const http = () => request(t.app.getHttpServer());
  const G1 = seedUuid('patient:G1');
  const V = 'd1b2c3d4-0000-4000-8000-000000000001';
  const at = () => new Date().toISOString();
  const events = async (type?: string) =>
    (await t.db.selectFrom('usage_events').selectAll().execute()).filter(
      (e) => !type || e.event_type === type,
    );

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('records the app’s events with ids and numbers only', async () => {
    const res = await http()
      .post('/usage-events')
      .set('Authorization', `Bearer ${saiyam}`)
      .send({
        events: [
          { type: 'review.opened', at: at(), visitId: V, seconds: 182.44 },
          { type: 'app.error', at: at(), code: 'SIGN-NET', screen: 'consult' },
        ],
      })
      .expect(202);
    expect(res.body).toEqual({ recorded: 2 });
    const rows = await events('app.review.opened');
    expect(rows[0]).toMatchObject({ user_id: seedUuid('user:saiyam'), meta: { visitId: V, seconds: 182.4 } });
  });

  it.each<[string, object]>([
    [
      'free text in an unknown key',
      { type: 'app.error', at: new Date().toISOString(), message: 'Patient X has…' },
    ],
    [
      'a sentence as the code',
      { type: 'app.error', at: new Date().toISOString(), code: 'could not sign the note' },
    ],
    ['an unknown type', { type: 'note.typed', at: new Date().toISOString() }],
    [
      'a field value instead of a key',
      { type: 'field.edited', at: new Date().toISOString(), field: 'BP 128/84' },
    ],
  ])('refuses %s', async (_name, event) => {
    await http()
      .post('/usage-events')
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ events: [event] })
      .expect(400);
  });

  it('records consult opened and signed on the server, with durations and capture counts', async () => {
    await http().post(`/queue/${G1}/open`).set('Authorization', `Bearer ${saiyam}`).expect(201);
    expect((await events('consult.opened'))[0]?.meta).toMatchObject({ patientId: G1 });
    const c = new Date().toISOString();
    await http()
      .put(`/visits/${V}`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({
        patientId: G1,
        fields: [
          {
            section: 'complaint',
            key: 'chief_complaint',
            value: 'x',
            source: 'typed',
            confirmed: true,
            clientUpdatedAt: c,
          },
          {
            section: 'vitals',
            key: 'bp',
            value: '120/80',
            source: 'dictated',
            confirmed: true,
            clientUpdatedAt: c,
          },
        ],
        diagnoses: [{ kind: 'icd10', icd10Code: 'K21.9', label: 'GERD' }],
        diagnosesClientUpdatedAt: c,
      })
      .expect(200);
    await http().post(`/visits/${V}/sign`).set('Authorization', `Bearer ${saiyam}`).send({}).expect(200);
    const signed = (await events('visit.signed'))[0]?.meta as Record<string, unknown>;
    expect(signed).toMatchObject({
      visitId: V,
      consultSeconds: expect.any(Number),
      draftSeconds: expect.any(Number),
      fieldsBySource: { typed: 1, dictated: 1, scanned: 0 },
      rxLines: 0,
      diagnoses: 1,
    });
    // Nothing clinical in any event.
    expect(JSON.stringify(await events())).not.toMatch(/120\/80|GERD/);
  });

  it('gives the admin counts by day, doctor and type', async () => {
    const day = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
    const res = await http()
      .get(`/admin/usage?from=${day}&to=${day}&doctorId=${seedUuid('user:saiyam')}`)
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    const rows = res.body as UsageRow[];
    expect(rows.find((r) => r.eventType === 'app.review.opened')).toMatchObject({
      count: 1,
      avgSeconds: 182,
      username: 'saiyam',
    });
    expect(rows.find((r) => r.eventType === 'visit.signed')?.count).toBe(1);
    await http()
      .get('/admin/usage?from=2026-12-01&to=2026-11-01')
      .set('Authorization', `Bearer ${admin}`)
      .expect(400);
    await http()
      .get(`/admin/usage?from=${day}&to=${day}`)
      .set('Authorization', `Bearer ${saiyam}`)
      .expect(403);
    await http()
      .post('/usage-events')
      .set('Authorization', `Bearer ${admin}`)
      .send({ events: [] })
      .expect(403);
  });
});
