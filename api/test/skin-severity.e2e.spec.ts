import request from 'supertest';
import type { PatientDetail, Trend, TrendOption } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** G5 is a new seed patient: no visits, so these are the only PASI / DLQI scores. */
const G5 = seedUuid('patient:G5');
const G1 = seedUuid('patient:G1');
/** One region's scores in the order E, I, S, area; fewer than four leaves it part-scored. */
const region = (r: string, ...v: number[]) =>
  Object.fromEntries(v.map((n, k) => [`pasi.${r}_${'eisa'[k]}`, String(n)]));
const dlqi = (...a: number[]) => Object.fromEntries(a.map((n, i) => [`dlqi.q${i + 1}`, String(n)]));

describe('PASI and DLQI on the patient summary and as trends (DIG-134)', () => {
  let t: TestApp;
  let saiyam: string;
  let signedVisit = '';
  const http = () => request(t.app.getHttpServer());
  const get = (path: string) => http().get(path).set('Authorization', `Bearer ${saiyam}`);

  /** A visit with these fields ("section.key"), written straight to the database. */
  async function visit(date: string, fields: Record<string, string>, sign = true): Promise<string> {
    const v = await t.db
      .insertInto('visits')
      .values({ patient_id: G5, doctor_id: seedUuid('user:saiyam'), visit_date: date })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('consult_fields')
      .values(
        Object.entries(fields).map(([k, value]) => {
          const [section, key] = k.split('.') as [string, string];
          return { visit_id: v.id, section, key, value, source: 'typed' as const, confirmed: true };
        }),
      )
      .execute();
    if (sign) {
      await t.db
        .updateTable('visits')
        .set({ status: 'signed', signed_at: new Date(`${date}T06:00:00Z`) })
        .where('id', '=', v.id)
        .execute();
    }
    return v.id;
  }

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    // PASI 0.3×7×3 + 0.4×8×4 = 6.3 + 12.8 = 19.1; DLQI 15
    await visit('2026-10-05', {
      ...region('trunk', 3, 2, 2, 3),
      ...region('lower', 3, 3, 2, 4),
      ...dlqi(2, 2, 1, 2, 2, 1, 2, 1, 1, 1),
    });
    await visit('2026-11-02', { ...region('head', 2, 1) }); // PASI incomplete, no DLQI: left out
    // PASI 0.2×5×2 + 0.4×6×2 = 2.0 + 4.8 = 6.8; no DLQI this visit
    signedVisit = await visit('2026-11-30', {
      ...region('upper', 2, 2, 1, 2),
      ...region('lower', 2, 2, 2, 2),
    });
    await visit('2026-12-10', { ...dlqi(0, 0, 0, 0, 0, 0, 0, 0, 0, 0) }, false); // draft: not counted
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('gives the newest complete PASI and DLQI, each with the one before', async () => {
    const d = (await get(`/patients/${G5}`).expect(200)).body as PatientDetail;
    expect(d.skinSeverity).toEqual({
      pasi: { value: 6.8, previous: 19.1, visitDate: '2026-11-30' },
      dlqi: { value: 15, previous: null, visitDate: '2026-10-05' },
    });
  });

  it('offers PASI and DLQI as trends, oldest first', async () => {
    const options = (await get(`/patients/${G5}/trends`).expect(200)).body as TrendOption[];
    expect(options.slice(0, 2)).toEqual([
      { code: 'PASI', name: 'PASI (psoriasis severity, 0–72)', count: 2 },
      { code: 'DLQI', name: 'DLQI (effect on daily life, 0–30)', count: 1 },
    ]);
    const pasi = (await get(`/patients/${G5}/trends/pasi`).expect(200)).body as Trend;
    expect(pasi.unit).toBe('/72');
    expect(pasi.points.map((p) => [p.date, p.value, p.text])).toEqual([
      ['2026-10-05', 19.1, '19.1'],
      ['2026-11-30', 6.8, '6.8'],
    ]);
    const dlqiTrend = (await get(`/patients/${G5}/trends/DLQI`).expect(200)).body as Trend;
    expect(dlqiTrend.points.map((p) => p.value)).toEqual([15]);
  });

  it('locks the scores once the visit is signed', async () => {
    await expect(
      t.db
        .updateTable('consult_fields')
        .set({ value: '0' })
        .where('visit_id', '=', signedVisit)
        .where('section', '=', 'pasi')
        .execute(),
    ).rejects.toThrow();
  });

  it('error: a patient with no scores has none and no trend', async () => {
    const d = (await get(`/patients/${G1}`).expect(200)).body as PatientDetail;
    expect(d.skinSeverity).toBeNull();
    await get(`/patients/${G1}/trends/PASI`).expect(404);
    await get(`/patients/${G1}/trends/DLQI`).expect(404);
  });
});
