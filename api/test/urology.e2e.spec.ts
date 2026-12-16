import request from 'supertest';
import type { PatientDetail, Trend, TrendOption } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** G5 is a new seed patient: no visits or reports, so these are the only urology findings. */
const G5 = seedUuid('patient:G5');
const G1 = seedUuid('patient:G1');

describe('urology findings on the patient summary and as trends (DIG-131)', () => {
  let t: TestApp;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const get = (path: string) => http().get(path).set('Authorization', `Bearer ${saiyam}`);

  /** A visit with these urology fields, written straight to the database. */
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
          section: 'uro',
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

  async function psa(date: string, value: string, confirmed = true): Promise<void> {
    const r = await t.db
      .insertInto('lab_reports')
      .values({ patient_id: G5, report_date: date, confirmed, created_at: new Date(`${date}T05:00:00Z`) })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('lab_values')
      .values({
        lab_report_id: r.id,
        test_code: 'PSA',
        test_name: 'PSA (total)',
        value_text: value,
        value_num: value,
        unit: 'ng/mL',
        confidence: '0.95',
      })
      .execute();
  }

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    await visit('2026-10-05', { qmax: '7', pvr: '180', stones: 'Right · Lower ureter · 6 mm' });
    await visit('2026-11-30', { qmax: '9', pvr: '120 ml', prostate_size: '45' });
    await visit('2026-12-10', { qmax: '20', stones: 'Left · Kidney · 3 mm' }, false); // draft: not counted
    await psa('2026-10-01', '3.1');
    await psa('2026-11-28', '4.2');
    await psa('2026-12-12', '9.9', false); // not confirmed: not counted
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('gives PSA from the lab reports and the latest Qmax, PVR and stones from signed visits', async () => {
    const d = (await get(`/patients/${G5}`).expect(200)).body as PatientDetail;
    expect(d.urology).toEqual({
      psa: { value: 4.2, date: '2026-11-28', previous: 3.1 },
      qmax: { value: 9, date: '2026-11-30' },
      pvr: { value: 120, date: '2026-11-30' },
      stones: { lines: ['Right · Lower ureter · 6 mm'], date: '2026-10-05' },
    });
  });

  it('offers Qmax, PVR and PSA as trends, oldest first', async () => {
    const options = (await get(`/patients/${G5}/trends`).expect(200)).body as TrendOption[];
    expect(options.map((o) => o.code)).toEqual(['QMAX', 'PVR', 'PSA']);
    const qmax = (await get(`/patients/${G5}/trends/qmax`).expect(200)).body as Trend;
    expect(qmax.unit).toBe('ml/s');
    expect(qmax.points.map((p) => [p.date, p.value])).toEqual([
      ['2026-10-05', 7],
      ['2026-11-30', 9],
    ]);
    const psaTrend = (await get(`/patients/${G5}/trends/PSA`).expect(200)).body as Trend;
    expect(psaTrend.points.map((p) => p.value)).toEqual([3.1, 4.2]);
  });

  it('error: a patient with no urology findings has none and no Qmax trend', async () => {
    const d = (await get(`/patients/${G1}`).expect(200)).body as PatientDetail;
    expect(d.urology).toBeNull();
    await get(`/patients/${G1}/trends/QMAX`).expect(404);
  });
});
