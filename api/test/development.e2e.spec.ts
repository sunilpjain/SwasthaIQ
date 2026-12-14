import request from 'supertest';
import {
  developmentLine,
  devRows,
  istToday,
  type AddedPatient,
  type PatientDetail,
} from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** YYYY-MM-DD, `days` before today in India. */
const daysAgo = (days: number): string => istToday(new Date(Date.now() - days * 86_400_000));

/** DIG-121: milestone marks from signed visits; the states come from shared code. */
describe('development milestones on the patient summary (DIG-121)', () => {
  let t: TestApp;
  let saiyam: string;
  let child: AddedPatient['patient'];
  const http = () => request(t.app.getHttpServer());
  const get = (path: string) => http().get(path).set('Authorization', `Bearer ${saiyam}`);

  async function visit(date: string, fields: Record<string, string>, sign = true): Promise<void> {
    const v = await t.db
      .insertInto('visits')
      .values({ patient_id: child.id, doctor_id: seedUuid('user:saiyam'), visit_date: date })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('consult_fields')
      .values(
        Object.entries(fields).map(([key, value]) => ({
          visit_id: v.id,
          section: 'development',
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
    // A fictitious sample child, about 20 months old.
    child = (
      (
        await http()
          .post('/patients')
          .set('Authorization', `Bearer ${saiyam}`)
          .send({ fullName: 'Baby Testdev', sex: 'F', dateOfBirth: daysAgo(610) })
          .expect(201)
      ).body as AddedPatient
    ).patient;
    await visit(daysAgo(120), { gm_walk: 'yes:15', ln_words: 'no', gm_run: '', not_a_milestone: 'yes' });
    await visit(daysAgo(30), { ln_words: 'NO', gm_run: 'maybe' });
    await visit(daysAgo(1), { ln_words: 'yes' }, false); // draft: not counted
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('sends signed marks oldest first, skipping unknown milestones and values', async () => {
    const d = (await get(`/patients/${child.id}`).expect(200)).body as PatientDetail;
    expect(d.development).toEqual([
      { milestoneId: 'gm_walk', value: 'yes:15', visitDate: daysAgo(120) },
      { milestoneId: 'ln_words', value: 'no', visitDate: daysAgo(120) },
      { milestoneId: 'ln_words', value: 'no', visitDate: daysAgo(30) },
    ]);
    const rows = devRows(d.patient.dateOfBirth!, d.development, istToday(new Date()));
    expect(developmentLine(rows)).toBe('Possible delay: language');
  });

  it('error: an adult gets no development marks', async () => {
    const d = (await get(`/patients/${seedUuid('patient:G1')}`).expect(200)).body as PatientDetail;
    expect(d.development).toEqual([]);
  });
});
