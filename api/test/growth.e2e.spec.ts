import request from 'supertest';
import { growthLines, istToday, type AddedPatient, type PatientDetail } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** YYYY-MM-DD, `days` before today in India. */
const daysAgo = (days: number): string => istToday(new Date(Date.now() - days * 86_400_000));

/** DIG-119: growth readings from signed visits; centiles are worked out in shared code. */
describe('growth readings on the patient summary (DIG-119)', () => {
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
          section: 'vitals',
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
    // A fictitious sample child, born 400 days ago.
    child = (
      (
        await http()
          .post('/patients')
          .set('Authorization', `Bearer ${saiyam}`)
          .send({ fullName: 'Baby Testgrowth', sex: 'M', dateOfBirth: daysAgo(400) })
          .expect(201)
      ).body as AddedPatient
    ).patient;
    await visit(daysAgo(218), { weight_kg: '7.9', length_cm: '67.6', head_circ_cm: '43.3', pulse: '120' });
    await visit(daysAgo(35), { weight_kg: '9.6 kg', head_circ_cm: 'not done' });
    await visit(daysAgo(1), { weight_kg: '9.9' }, false); // draft: not counted
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('sends signed readings oldest first, skipping text that is not a number', async () => {
    const d = (await get(`/patients/${child.id}`).expect(200)).body as PatientDetail;
    expect(d.growth.map(({ visitId: _v, ...g }) => g)).toEqual([
      { date: daysAgo(218), weightKg: 7.9, lengthCm: 67.6, heightCm: null, headCm: 43.3 },
      { date: daysAgo(35), weightKg: 9.6, lengthCm: null, heightCm: null, headCm: null },
    ]);
    const lines = growthLines(d.growth[0]!, d.patient);
    expect(lines.map((l) => l.measure)).toEqual(['weight', 'stature', 'head', 'bmi', 'weightForStature']);
    expect(lines.every((l) => / centile$/.test(l.centile))).toBe(true);
  });

  it('error: an adult gets no growth readings', async () => {
    const d = (await get(`/patients/${seedUuid('patient:G1')}`).expect(200)).body as PatientDetail;
    expect(d.growth).toEqual([]);
  });
});
