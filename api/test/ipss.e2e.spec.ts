import request from 'supertest';
import type { PatientDetail, Trend, TrendOption } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** G5 is a new seed patient: no visits, so these are the only IPSS scores. */
const G5 = seedUuid('patient:G5');
const G1 = seedUuid('patient:G1');
const all = (...a: number[]) => Object.fromEntries(a.map((n, i) => [`q${i + 1}`, String(n)]));

describe('IPSS on the patient summary and as a trend (DIG-130)', () => {
  let t: TestApp;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const get = (path: string) => http().get(path).set('Authorization', `Bearer ${saiyam}`);

  /** A visit with these IPSS fields, written straight to the database. */
  async function visit(date: string, fields: Record<string, string>, sign = true): Promise<void> {
    const v = await t.db
      .insertInto('visits')
      .values({ patient_id: G5, doctor_id: seedUuid('user:saiyam'), visit_date: date })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('consult_fields')
      .values(
        Object.entries(fields).map(([key, value]) => ({
          visit_id: v.id,
          section: 'ipss',
          key,
          value,
          source: 'typed' as const,
          confirmed: true,
        })),
      )
      .execute();
    if (sign) {
      await t.db
        .updateTable('visits')
        .set({ status: 'signed', signed_at: new Date(`${date}T06:00:00Z`) })
        .where('id', '=', v.id)
        .execute();
    }
  }

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    await visit('2026-10-05', { total: '21' }); // said as a total
    await visit('2026-11-02', all(3, 2, 2)); // incomplete: left out
    await visit('2026-11-30', { ...all(3, 2, 2, 1, 3, 1, 2), qol: '4' }); // 14
    await visit('2026-12-10', all(0, 0, 0, 0, 0, 0, 0), false); // draft: not counted
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('gives the newest signed total, its QoL and the total before it', async () => {
    const d = (await get(`/patients/${G5}`).expect(200)).body as PatientDetail;
    expect(d.ipss).toEqual({ total: 14, qol: 4, visitDate: '2026-11-30', previous: 21 });
  });

  it('offers IPSS as a trend, oldest first', async () => {
    const options = (await get(`/patients/${G5}/trends`).expect(200)).body as TrendOption[];
    expect(options[0]).toEqual({ code: 'IPSS', name: 'IPSS (prostate symptoms, 0–35)', count: 2 });
    const trend = (await get(`/patients/${G5}/trends/ipss`).expect(200)).body as Trend;
    expect(trend.unit).toBe('/35');
    expect(trend.points.map((p) => [p.date, p.value])).toEqual([
      ['2026-10-05', 21],
      ['2026-11-30', 14],
    ]);
  });

  it('error: a patient with no IPSS has none and no trend', async () => {
    const d = (await get(`/patients/${G1}`).expect(200)).body as PatientDetail;
    expect(d.ipss).toBeNull();
    await get(`/patients/${G1}/trends/IPSS`).expect(404);
  });
});
