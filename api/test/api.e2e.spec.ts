import request from 'supertest';
import { sql } from 'kysely';
import type { UserSummary, AdminUserRow, QueueEntry } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seed, seedUuid } from '../src/seed/seed';
import { QueueResetScheduler, SCHEDULED_RESET_ACTION } from '../src/clinic/queue-reset.scheduler';

describe('API integration (real PostgreSQL)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let admin: string;
  const http = () => request(t.app.getHttpServer());
  const G3 = seedUuid('patient:G3');
  const E2 = seedUuid('patient:E2');
  const E4 = seedUuid('patient:E4');
  const G6 = seedUuid('patient:G6');
  const statuses = (q: QueueEntry[]) => Object.fromEntries(q.map((e) => [e.patient.token, e.status]));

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

  describe('GET /health', () => {
    it('is public and reports the database up', async () => {
      const res = await http().get('/health').expect(200);
      expect(res.body).toMatchObject({ status: 'ok', db: 'up', version: 'test' });
    });
  });

  describe('GET /me', () => {
    it('returns the doctor profile', async () => {
      const res = await http().get('/me').set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect(res.body).toMatchObject({ username: 'saiyam', role: 'doctor', specialty: 'gastro' });
    });
    it('works for admin too', async () => {
      const res = await http().get('/me').set('Authorization', `Bearer ${admin}`).expect(200);
      expect(res.body.role).toBe('admin');
    });
    it('rejects a request with no token', async () => {
      const res = await http().get('/me').expect(401);
      expect(res.body.code).toBe('token_missing');
    });
  });

  describe('auth (DIG-37)', () => {
    it('rejects an expired token', async () => {
      const old = await t.tokenFor('saiyam', { iat: Math.floor(Date.now() / 1000) - 7200, expiresIn: 60 });
      const res = await http().get('/queue').set('Authorization', `Bearer ${old}`).expect(401);
      expect(res.body.code).toBe('token_expired');
    });
    it('rejects an ID token, a foreign client and a foreign issuer', async () => {
      for (const extra of [{ tokenUse: 'id' }, { clientId: 'other' }, { issuer: 'https://evil.example' }]) {
        const bad = await t.tokenFor('saiyam', extra);
        const res = await http().get('/queue').set('Authorization', `Bearer ${bad}`).expect(401);
        expect(res.body.code).toBe('token_invalid');
      }
    });
    it('rejects a malformed Authorization header', async () => {
      await http().get('/queue').set('Authorization', 'Basic abc').expect(401);
      await http().get('/queue').set('Authorization', 'Bearer not.a.jwt').expect(401);
    });
    it('rejects an unknown user', async () => {
      const ghost = await t.tokenFor('ghost', { groups: ['doctor'] });
      const res = await http().get('/me').set('Authorization', `Bearer ${ghost}`).expect(401);
      expect(res.body.code).toBe('unknown_user');
    });
    it('rejects a token whose Cognito group does not match the DB role', async () => {
      const t2 = await t.tokenFor('saiyam', { groups: ['admin'] });
      const res = await http().get('/me').set('Authorization', `Bearer ${t2}`).expect(403);
      expect(res.body.code).toBe('role_mismatch');
    });
    it('keeps admin out of doctor endpoints and doctors out of admin endpoints', async () => {
      const a = await http().get('/queue').set('Authorization', `Bearer ${admin}`).expect(403);
      expect(a.body.code).toBe('wrong_role');
      await http().get('/admin/users').set('Authorization', `Bearer ${saiyam}`).expect(403);
      await http().post('/admin/queue/reset').set('Authorization', `Bearer ${samradnyee}`).expect(403);
    });
  });

  describe('queue', () => {
    it('lists every clinic patient with the doctor’s own first (DIG-139: 57)', async () => {
      const res = await http().get('/queue').set('Authorization', `Bearer ${samradnyee}`).expect(200);
      const q = res.body as QueueEntry[];
      expect(q).toHaveLength(57);
      expect(q.slice(0, 6).every((e) => e.isMine)).toBe(true);
      expect(q.slice(0, 6).every((e) => e.doctorName === 'Dr. Samradnyee Shah')).toBe(true);
      expect(q.slice(6).every((e) => e.doctorName !== 'Dr. Samradnyee Shah')).toBe(true);
      expect(q.every((e) => e.inConsultWithName === null)).toBe(true);
      const firstTwelve = q.filter((e) => /^[EG]/.test(e.patient.token));
      expect(firstTwelve.map((e) => e.patient.token)).toEqual([
        'E1',
        'E2',
        'E3',
        'E4',
        'E5',
        'E6',
        'G1',
        'G2',
        'G3',
        'G4',
        'G5',
        'G6',
      ]);
      // Each doctor's last appointment has not arrived yet; everyone else is waiting.
      expect(firstTwelve.filter((e) => e.status === 'not_arrived').map((e) => e.patient.token)).toEqual([
        'E6',
        'G6',
      ]);
      expect(firstTwelve.filter((e) => e.status === 'waiting')).toHaveLength(10);
      // DIG-118: five sample patients for each of the seven new doctors, by specialty prefix.
      for (const prefix of ['M', 'C', 'O', 'P', 'U']) {
        expect(q.filter((e) => e.patient.token.startsWith(prefix))).toHaveLength(5);
      }
      // DIG-138: two dermatologists, five each (D1–D5 and D6–D10).
      expect(q.filter((e) => e.patient.token.startsWith('D'))).toHaveLength(10);
      // DIG-139: two gynaecologists (W1–W5 and W6–W10).
      expect(q.filter((e) => e.patient.token.startsWith('W'))).toHaveLength(10);
    });

    it('shows appointment and check-in times, own patients sorted by appointment', async () => {
      const res = await http().get('/queue').set('Authorization', `Bearer ${saiyam}`).expect(200);
      const q = res.body as QueueEntry[];
      const mine = q.slice(0, 6);
      expect(mine.every((e) => e.isMine)).toBe(true);
      const times = mine.map((e) => Date.parse(e.appointmentAt));
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(times[1]! - times[0]!).toBe(15 * 60 * 1000);
      for (const e of q) {
        if (e.status === 'not_arrived') expect(e.checkedInAt).toBeNull();
        else expect(Date.parse(e.checkedInAt!)).toBeLessThan(Date.parse(e.appointmentAt));
      }
    });

    it('opening a patient who has not arrived checks them in', async () => {
      const res = await http().post(`/queue/${G6}/open`).set('Authorization', `Bearer ${saiyam}`).expect(201);
      const e = res.body as QueueEntry;
      expect(e.status).toBe('in_consult');
      expect(e.inConsultWithUserId).toBeTruthy();
      expect(Math.abs(Date.parse(e.checkedInAt!) - Date.now())).toBeLessThan(60_000);
    });

    it('opening a patient sets In consult; the other doctor can read but not consult (DIG-96)', async () => {
      const r1 = await http().post(`/queue/${G3}/open`).set('Authorization', `Bearer ${saiyam}`).expect(201);
      expect(r1.body.status).toBe('in_consult');
      expect(r1.body.inConsultWithName).toBe('Dr. Saiyam Shah');
      // G3 is booked with Dr. Saiyam: Dr. Samradnyee is refused, with no override.
      const r2 = await http()
        .post(`/queue/${G3}/open`)
        .set('Authorization', `Bearer ${samradnyee}`)
        .expect(403);
      expect(r2.body.code).toBe('not_your_patient');
      await http()
        .post(`/queue/${G3}/open?force=true`)
        .set('Authorization', `Bearer ${samradnyee}`)
        .expect(403);
      // ...but reading the patient stays open to both doctors.
      await http().get(`/patients/${G3}`).set('Authorization', `Bearer ${samradnyee}`).expect(200);
      // The refusal left the queue as it was.
      const q = await http().get('/queue').set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect((q.body as QueueEntry[]).find((e) => e.patient.id === G3)?.inConsultWithName).toBe(
        'Dr. Saiyam Shah',
      );
    });

    it('404s an unknown patient and 400s a non-UUID', async () => {
      await http()
        .post(`/queue/${seedUuid('nobody')}/open`)
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(404);
      await http().post('/queue/not-a-uuid/open').set('Authorization', `Bearer ${saiyam}`).expect(400);
    });

    it('doctor reset puts everyone back with fresh times and keeps history; admin cannot use it', async () => {
      await http().post(`/queue/${E2}/open`).set('Authorization', `Bearer ${samradnyee}`).expect(201);
      await http().post('/queue/reset').set('Authorization', `Bearer ${admin}`).expect(403);
      const res = await http().post('/queue/reset').set('Authorization', `Bearer ${samradnyee}`).expect(200);
      expect(res.body).toEqual({ reset: 60 }); // 57 clinic patients + 3 for the Play review account
      const q = (await http().get('/queue').set('Authorization', `Bearer ${saiyam}`).expect(200))
        .body as QueueEntry[];
      expect(statuses(q)).toMatchObject({
        E2: 'waiting',
        G3: 'waiting',
        G6: 'not_arrived',
        E6: 'not_arrived',
      });
      expect(q.every((e) => e.inConsultWithUserId === null)).toBe(true);
      const p = await http().get(`/patients/${E2}`).set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect(p.body.visits).toHaveLength(2);
    });

    it('the 2 am job resets the queue and audits it as the system', async () => {
      await http().post(`/queue/${G3}/open`).set('Authorization', `Bearer ${saiyam}`).expect(201);
      const reset = await t.app.get(QueueResetScheduler).run();
      expect(reset).toBe(60); // 57 clinic patients + 3 for the Play review account
      const q = (await http().get('/queue').set('Authorization', `Bearer ${saiyam}`).expect(200))
        .body as QueueEntry[];
      expect(statuses(q).G3).toBe('waiting');
      const audit = await http()
        .get('/admin/audit?limit=5')
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      expect(audit.body[0]).toMatchObject({ action: SCHEDULED_RESET_ACTION, username: 'system' });
    });
  });

  describe('patients and visits', () => {
    it('shows a shared patient’s visits by both doctors, newest first', async () => {
      const res = await http().get(`/patients/${E2}`).set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect(res.body.patient.fullName).toBe('Nilesh Rana');
      const doctors = res.body.visits.map((v: { doctorName: string }) => v.doctorName);
      expect(doctors).toEqual(['Dr. Samradnyee Shah', 'Dr. Saiyam Shah']);
      expect(res.body.visits.every((v: { status: string }) => v.status === 'signed')).toBe(true);
    });

    it('returns visit detail with fields, Rx lines and labs', async () => {
      const res = await http()
        .get(`/visits/${seedUuid('visit:E6-v1')}`)
        .set('Authorization', `Bearer ${samradnyee}`)
        .expect(200);
      expect(res.body.rxLines).toHaveLength(2);
      expect(res.body.rxLines[0]).toMatchObject({ medicineBrand: 'Pred Forte', eye: 'RE' });
      expect(res.body.rxLines[0].taper).toContain('week 4');
      const labs = await http()
        .get(`/visits/${seedUuid('visit:G3-v2')}`)
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(200);
      expect(
        labs.body.labReports[0].values.find((v: { testCode: string }) => v.testCode === 'ALT').value,
      ).toBe('94');
    });

    it('gives trend data: Imran’s ALT, Nilesh’s HbA1c and Bhavesh’s IOP (DIG-49)', async () => {
      const alt = await http()
        .get(`/patients/${G3}/trends/alt`)
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(200);
      expect(alt.body).toMatchObject({ code: 'ALT', unit: 'U/L' });
      expect(alt.body.points.map((p: { value: number; flag: string }) => [p.value, p.flag])).toEqual([
        [112, 'H'],
        [94, 'H'],
      ]);
      const a1c = await http()
        .get(`/patients/${E2}/trends/HBA1C`)
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(200);
      expect(a1c.body.points.map((p: { text: string }) => p.text)).toEqual(['9.2', '8.4']);
      const options = await http()
        .get(`/patients/${E4}/trends`)
        .set('Authorization', `Bearer ${samradnyee}`)
        .expect(200);
      expect(options.body[0]).toMatchObject({ code: 'IOP', count: 2 });
      const iop = await http()
        .get(`/patients/${E4}/trends/IOP`)
        .set('Authorization', `Bearer ${samradnyee}`)
        .expect(200);
      expect(
        iop.body.points
          .filter((p: { series: string }) => p.series === 'OD')
          .map((p: { value: number }) => p.value),
      ).toEqual([26, 19]);
      expect(iop.body.points[0].flag).toBe('H');
      await http().get(`/patients/${G3}/trends/NOPE`).set('Authorization', `Bearer ${saiyam}`).expect(404);
    });

    it('keeps the Play review account and the clinic apart (queue and search)', async () => {
      const reviewer = await t.tokenFor('playreview');
      const tokens = async (tok: string, path: string) =>
        (
          (await http().get(path).set('Authorization', `Bearer ${tok}`).expect(200)).body as {
            token?: string;
            patient?: { token: string };
          }[]
        )
          .map((x) => x.patient?.token ?? x.token)
          .sort();
      expect(await tokens(reviewer, '/queue')).toEqual(['R1', 'R2', 'R3']);
      expect(await tokens(reviewer, '/patients?q=sample')).toEqual(['R1', 'R2', 'R3']);
      expect(await tokens(reviewer, '/patients?q=kanta')).toEqual([]); // a clinic patient (E1)
      const clinic = await tokens(saiyam, '/queue');
      expect(clinic).toHaveLength(57);
      expect(clinic.some((tk) => tk?.startsWith('R'))).toBe(false);
      expect(await tokens(samradnyee, '/patients?q=sample')).toEqual([]);
    });

    it('searches by name, phone and token', async () => {
      const byName = await http()
        .get('/patients?q=kanta')
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(200);
      expect(byName.body[0].token).toBe('E1');
      const byPhone = await http()
        .get('/patients?q=10004')
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(200);
      expect(byPhone.body[0].token).toBe('G4');
      const byToken = await http().get('/patients?q=g6').set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect(byToken.body[0].fullName).toBe('Harish Mehta');
      const short = await http().get('/patients?q=a').set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect(short.body).toEqual([]);
    });

    it('keeps search and trends doctor-only, and 400s a non-UUID trend', async () => {
      await http().get('/patients?q=kanta').set('Authorization', `Bearer ${admin}`).expect(403);
      await http().get(`/patients/${G3}/trends/alt`).set('Authorization', `Bearer ${admin}`).expect(403);
      await http()
        .get('/patients/not-a-uuid/trends/alt')
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(400);
    });

    it('404s unknown patients and visits', async () => {
      await http()
        .get(`/patients/${seedUuid('none')}`)
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(404);
      await http()
        .get(`/visits/${seedUuid('none')}`)
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(404);
    });
  });

  describe('data model rules (DIG-2)', () => {
    it('signed visits are read-only at the database level', async () => {
      const id = seedUuid('visit:G1-v1');
      await expect(
        sql`UPDATE visits SET diagnosis = 'changed' WHERE id = ${id}`.execute(t.db),
      ).rejects.toThrow(/read-only/);
      await expect(sql`DELETE FROM visits WHERE id = ${id}`.execute(t.db)).rejects.toThrow(
        /cannot be deleted/,
      );
      await expect(
        sql`UPDATE consult_fields SET value = 'x' WHERE visit_id = ${id}`.execute(t.db),
      ).rejects.toThrow(/read-only/);
      await expect(
        sql`UPDATE rx_lines SET dose = '2' WHERE prescription_id = ${seedUuid('rx:G1-v1')}`.execute(t.db),
      ).rejects.toThrow(/read-only/);
    });

    it('amendments are stored separately', async () => {
      const id = seedUuid('visit:G1-v1');
      await t.db
        .insertInto('visit_amendments')
        .values({
          visit_id: id,
          version: 2,
          amended_by: seedUuid('user:saiyam'),
          reason: 'typo',
          changes: JSON.stringify({ diagnosis: 'GERD' }),
        })
        .execute();
      const n = await t.db
        .selectFrom('visit_amendments')
        .select(t.db.fn.countAll().as('n'))
        .executeTakeFirstOrThrow();
      expect(Number(n.n)).toBe(1);
    });
  });

  describe('admin (DIG-36 seed actions)', () => {
    it('Clear test visits removes only visits made during testing', async () => {
      const before = await http().get('/admin/stats').set('Authorization', `Bearer ${admin}`).expect(200);
      expect(before.body).toMatchObject({ patients: 60, visits: 93, testVisits: 0 }); // incl. R1–R3 and R1-v1

      // A doctor's test visit, signed.
      const v = await t.db
        .insertInto('visits')
        .values({
          patient_id: G3,
          doctor_id: seedUuid('user:saiyam'),
          visit_date: '2026-11-20',
          diagnosis: 'test',
          icd10_code: null,
          follow_up: null,
          signed_at: null,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await t.db
        .insertInto('consult_fields')
        .values({
          visit_id: v.id,
          section: 'complaint',
          key: 'chief_complaint',
          value: 'x',
          source: 'dictated',
          confidence: 0.9,
          original_language: 'gu',
          original_transcript: null,
        })
        .execute();
      await t.db
        .updateTable('visits')
        .set({ status: 'signed', signed_at: new Date() })
        .where('id', '=', v.id)
        .execute();

      const res = await http()
        .post('/admin/test-visits/clear')
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      expect(res.body).toEqual({ deleted: 1 });
      const after = await http().get('/admin/stats').set('Authorization', `Bearer ${admin}`).expect(200);
      expect(after.body).toMatchObject({ visits: 93, testVisits: 0 });
    });

    it('Reset queue puts everyone back to Waiting and keeps history', async () => {
      await http().post(`/queue/${E2}/open`).set('Authorization', `Bearer ${samradnyee}`).expect(201);
      const res = await http().post('/admin/queue/reset').set('Authorization', `Bearer ${admin}`).expect(200);
      expect(res.body).toEqual({ reset: 60 }); // 57 clinic patients + 3 for the Play review account
      const q = await http().get('/queue').set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect((q.body as QueueEntry[]).filter((e) => e.status === 'waiting')).toHaveLength(46); // 57 less each doctor's last (11)
      expect((q.body as QueueEntry[]).filter((e) => e.status === 'not_arrived')).toHaveLength(11); // each doctor's last appointment
      const p = await http().get(`/patients/${E2}`).set('Authorization', `Bearer ${saiyam}`).expect(200);
      expect(p.body.visits).toHaveLength(2);
    });

    it('seed is idempotent', async () => {
      const again = await seed(t.db);
      expect(again).toEqual({ users: 13, patients: 60, visitsCreated: 0 });
    });

    it('records every write in the audit log with user and time', async () => {
      const res = await http()
        .get('/admin/audit?limit=50')
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      const actions = res.body.map((r: { action: string }) => r.action);
      expect(actions).toEqual(
        expect.arrayContaining(['queue.reset', 'visits.clear_test', 'POST /queue/:patientId/open']),
      );
      const refused = res.body.find(
        (r: { status_code: number; action: string }) =>
          r.status_code === 403 && r.action === 'POST /queue/:patientId/open',
      );
      expect(refused).toMatchObject({ username: 'samradnyee', entity_id: G3 });
      expect(res.body.every((r: { at: string }) => Boolean(r.at))).toBe(true);
    });

    it('keeps stats, audit and Clear test visits admin-only', async () => {
      await http().get('/admin/stats').set('Authorization', `Bearer ${saiyam}`).expect(403);
      await http().get('/admin/audit').set('Authorization', `Bearer ${saiyam}`).expect(403);
      await http().post('/admin/test-visits/clear').set('Authorization', `Bearer ${samradnyee}`).expect(403);
    });

    it('400s a non-numeric audit limit', async () => {
      await http().get('/admin/audit?limit=abc').set('Authorization', `Bearer ${admin}`).expect(400);
    });

    it('lists users', async () => {
      const res = await http().get('/admin/users').set('Authorization', `Bearer ${admin}`).expect(200);
      expect(res.body.map((u: { username: string }) => u.username)).toEqual([
        'admin',
        'ashit',
        'ayesha',
        'maithili',
        'mugdha',
        'omkar',
        'playreview',
        'rohan',
        'saiyam',
        'samradnyee',
        'shreesha',
        'stuti',
        'varsha',
      ]);
      const review = (res.body as AdminUserRow[]).find((u) => u.username === 'playreview');
      expect(review).toMatchObject({ role: 'doctor', is_reviewer: true, enabled: expect.any(Boolean) });
      expect((res.body as AdminUserRow[]).filter((u) => u.is_reviewer)).toHaveLength(1);
    });
  });

  describe('remote sign-out and disable (DIG-32 / DIG-37)', () => {
    it('a token issued before remote sign-out is rejected; a fresh login works', async () => {
      const oldToken = await t.tokenFor('samradnyee', { iat: Math.floor(Date.now() / 1000) - 10 });
      await http().get('/me').set('Authorization', `Bearer ${oldToken}`).expect(200);
      await http()
        .post('/admin/users/Samradnyee/sign-out')
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      expect(t.cognito.calls).toContain('signOut:samradnyee');
      const res = await http().get('/me').set('Authorization', `Bearer ${oldToken}`).expect(401);
      expect(res.body.code).toBe('session_revoked');
      const fresh = await t.tokenFor('samradnyee', { iat: Math.floor(Date.now() / 1000) + 1 });
      await http().get('/me').set('Authorization', `Bearer ${fresh}`).expect(200);
    });

    it('a disabled user is rejected, and can be re-enabled', async () => {
      await http()
        .put('/admin/users/saiyam/enabled')
        .send({ enabled: false })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      const res = await http().get('/me').set('Authorization', `Bearer ${saiyam}`).expect(401);
      expect(res.body.code).toBe('user_disabled');
      await http()
        .put('/admin/users/saiyam/enabled')
        .send({ enabled: true })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      expect(t.cognito.calls).toEqual(
        expect.arrayContaining(['setEnabled:saiyam:false', 'setEnabled:saiyam:true']),
      );
    });

    it('DIG-117: a new specialty doctor signs in with their name and specialty, and the admin can turn them off and sign them out', async () => {
      const tok = await t.tokenFor('omkar', { iat: Math.floor(Date.now() / 1000) - 10 });
      const me = (await http().get('/me').set('Authorization', `Bearer ${tok}`).expect(200))
        .body as UserSummary;
      expect(me).toMatchObject({ displayName: 'Dr. Omkar Sagade', role: 'doctor', specialty: 'urology' });
      await http().post('/admin/users/Omkar/sign-out').set('Authorization', `Bearer ${admin}`).expect(200);
      expect((await http().get('/me').set('Authorization', `Bearer ${tok}`).expect(401)).body.code).toBe(
        'session_revoked',
      );
      await http()
        .put('/admin/users/omkar/enabled')
        .send({ enabled: false })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      const fresh = await t.tokenFor('omkar', { iat: Math.floor(Date.now() / 1000) + 1 });
      expect((await http().get('/me').set('Authorization', `Bearer ${fresh}`).expect(401)).body.code).toBe(
        'user_disabled',
      );
      await http()
        .put('/admin/users/omkar/enabled')
        .send({ enabled: true })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200);
      await http().get('/me').set('Authorization', `Bearer ${fresh}`).expect(200);
    });

    it('404s an unknown user', async () => {
      await http().post('/admin/users/nobody/sign-out').set('Authorization', `Bearer ${admin}`).expect(404);
      await http()
        .put('/admin/users/nobody/enabled')
        .send({ enabled: false })
        .set('Authorization', `Bearer ${admin}`)
        .expect(404);
    });

    it('refuses to turn off or sign out the admin login (DIG-76)', async () => {
      const off = await http()
        .put('/admin/users/admin/enabled')
        .send({ enabled: false })
        .set('Authorization', `Bearer ${admin}`)
        .expect(409);
      expect(off.body.code).toBe('not_a_doctor');
      await http().post('/admin/users/admin/sign-out').set('Authorization', `Bearer ${admin}`).expect(409);
      expect(t.cognito.calls.some((c) => c.includes(':admin'))).toBe(false);
      await http().get('/me').set('Authorization', `Bearer ${admin}`).expect(200);
    });

    it('400s a non-boolean enabled value', async () => {
      await http()
        .put('/admin/users/saiyam/enabled')
        .send({ enabled: 'maybe' })
        .set('Authorization', `Bearer ${admin}`)
        .expect(400);
    });
  });
});
