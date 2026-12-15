import request from 'supertest';
import { sql } from 'kysely';
import { SPECIALTIES, type MedicineCatalogue, type UserSummary } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';

describe('more specialties (DIG-115)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await startApp();
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  const setSpecialty = (specialty: string) =>
    sql`UPDATE users SET specialty = ${specialty} WHERE username = 'saiyam'`.execute(t.db);

  it('the database accepts every specialty the app knows, and nothing else', async () => {
    for (const s of SPECIALTIES) await setSpecialty(s);
    await expect(setSpecialty('cardiology')).rejects.toThrow(/users_specialty_check/);
    await setSpecialty('gastro');
  });

  it('a doctor of a new specialty signs in and gets their own list first', async () => {
    await setSpecialty('orthopaedics');
    const tok = await t.tokenFor('saiyam');
    const me = (await http().get('/me').set('Authorization', `Bearer ${tok}`).expect(200))
      .body as UserSummary;
    expect(me.specialty).toBe('orthopaedics');
    const cat = (await http().get('/medicines').set('Authorization', `Bearer ${tok}`).expect(200))
      .body as MedicineCatalogue;
    // DIG-127: the orthopaedic list and order sets first; every other medicine for search, once.
    expect(cat.medicines[0]?.specialty).toBe('orthopaedics');
    expect(cat.medicines.find((m) => m.generic === 'paracetamol' && m.strength === '650 mg')?.specialty).toBe(
      'orthopaedics',
    );
    expect(cat.orderSets.map((o) => o.name)).toEqual([
      'Acute low back pain',
      'Knee osteoarthritis',
      'After fracture fixation',
    ]);
    await setSpecialty('gastro');
  });

  it('DIG-128: a urology or dermatology doctor signs in with their specialty', async () => {
    for (const s of ['urology', 'dermatology'] as const) {
      await setSpecialty(s);
      const tok = await t.tokenFor('saiyam');
      const me = (await http().get('/me').set('Authorization', `Bearer ${tok}`).expect(200))
        .body as UserSummary;
      expect(me.specialty).toBe(s);
    }
    await setSpecialty('gastro');
  });

  it('error: a missing token is refused', async () => {
    await http().get('/me').expect(401);
  });
});
