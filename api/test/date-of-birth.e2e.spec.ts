import request from 'supertest';
import { ageYearsFrom, istToday, type AddedPatient, type QueueEntry } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';

/** YYYY-MM-DD, `days` before today in India. */
const daysAgo = (days: number): string => istToday(new Date(Date.now() - days * 86_400_000));

// Fictitious sample patients only.
const BABY = { fullName: 'Baby Testmehta', sex: 'F' };

describe('patient date of birth (DIG-116)', () => {
  let t: TestApp;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const as = (tok: string) => `Bearer ${tok}`;

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('adds a child by date of birth; the age in years is worked out from it', async () => {
    const dob = daysAgo(400);
    const res = await http()
      .post('/patients')
      .set('Authorization', as(saiyam))
      .send({ ...BABY, dateOfBirth: dob })
      .expect(201);
    const added = res.body as AddedPatient;
    expect(added.patient).toMatchObject({ dateOfBirth: dob, ageYears: ageYearsFrom(dob, istToday()) });

    await http().post(`/patients/${added.patient.id}/appointment`).set('Authorization', as(saiyam)).send({});
    const q = (await http().get('/queue').set('Authorization', as(saiyam)).expect(200)).body as QueueEntry[];
    expect(q.find((e) => e.patient.id === added.patient.id)?.patient.dateOfBirth).toBe(dob);
  });

  it('works out the age from the date of birth, not the stored years, as the child grows', async () => {
    const added = (
      await http()
        .post('/patients')
        .set('Authorization', as(saiyam))
        .send({ ...BABY, fullName: 'Toddler Testmehta', dateOfBirth: daysAgo(30) })
        .expect(201)
    ).body as AddedPatient;
    // Pretend it was added three years ago with the age as it was then.
    const dob = daysAgo(3 * 366);
    await t.db
      .updateTable('patients')
      .set({ date_of_birth: dob, age_years: 0 })
      .where('id', '=', added.patient.id)
      .execute();
    const list = (await http().get('/patients/added').set('Authorization', as(saiyam)).expect(200))
      .body as AddedPatient[];
    expect(list.find((a) => a.patient.id === added.patient.id)?.patient.ageYears).toBe(3);
  });

  it('error: refuses a future date, both age and date, or neither; names only the field', async () => {
    const cases: [object, string][] = [
      [{ ...BABY, dateOfBirth: daysAgo(-2) }, 'dateOfBirth'],
      [{ ...BABY, dateOfBirth: '2026-02-30' }, 'dateOfBirth'],
      [{ ...BABY, dateOfBirth: daysAgo(100), ageYears: 0 }, 'ageYears'],
      [{ ...BABY }, 'ageYears'],
    ];
    for (const [body, field] of cases) {
      const res = await http().post('/patients').set('Authorization', as(saiyam)).send(body).expect(400);
      expect(res.body.code).toBe('invalid_body');
      expect(res.body.message).toMatch(new RegExp(`^${field} `));
      expect(res.body.message).not.toContain('Testmehta');
    }
  });
});
