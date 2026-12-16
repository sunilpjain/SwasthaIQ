import request from 'supertest';
import type { PatientDetail, Trend, TrendOption } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** G5 is a new seed patient: no visits, so these are the only pain scores. */
const G5 = seedUuid('patient:G5');
const G1 = seedUuid('patient:G1');

describe('pain score on the patient summary and as a trend (DIG-123)', () => {
  let t: TestApp;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const get = (path: string) => http().get(path).set('Authorization', `Bearer ${saiyam}`);

  /** A signed visit with these pain fields, written straight to the database. */
  async function signedVisit(date: string, fields: Record<string, string>, sign = true): Promise<void> {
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
          section: 'pain',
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
    await signedVisit('2026-11-02', { score: '7', site: 'Knee' });
    await signedVisit('2026-11-16', { score: 'severe' }); // not 0–10: left out
    await signedVisit('2026-11-30', { score: '4' });
    await signedVisit('2026-12-10', { score: '1' }, false); // draft: not counted
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('gives the newest signed score and the one before it', async () => {
    const d = (await get(`/patients/${G5}`).expect(200)).body as PatientDetail;
    expect(d.pain).toEqual({ score: 4, visitDate: '2026-11-30', previous: 7 });
  });

  it('offers PAIN as a trend, oldest first', async () => {
    const options = (await get(`/patients/${G5}/trends`).expect(200)).body as TrendOption[];
    expect(options[0]).toEqual({ code: 'PAIN', name: 'Pain score (0–10)', count: 2 });
    const trend = (await get(`/patients/${G5}/trends/pain`).expect(200)).body as Trend;
    expect(trend.unit).toBe('/10');
    expect(trend.points.map((p) => [p.date, p.value])).toEqual([
      ['2026-11-02', 7],
      ['2026-11-30', 4],
    ]);
  });

  it('error: a patient with no pain score has none and no trend', async () => {
    const d = (await get(`/patients/${G1}`).expect(200)).body as PatientDetail;
    expect(d.pain).toBeNull();
    await get(`/patients/${G1}/trends/PAIN`).expect(404);
  });
});
