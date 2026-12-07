import request from 'supertest';
import type { AddedPatient, QueueEntry } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { istMidnight } from '../src/clinic/queue-schedule';
import { resetQueue, seedUuid } from '../src/seed/seed';

// Fictitious sample patients only (DIG-106).
const RAVI = { fullName: 'Ravi Testpatel', sex: 'M', ageYears: 47, phone: '+91 98250 11223' };
const ANITA = { fullName: 'Anita Samplewala', sex: 'O', ageYears: 33 };

describe('add a sample patient and book them today (DIG-106)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let reviewer: string;
  let admin: string;
  const http = () => request(t.app.getHttpServer());
  const as = (tok: string) => `Bearer ${tok}`;
  const add = async (body: object, tok = saiyam): Promise<AddedPatient> =>
    (await http().post('/patients').set('Authorization', as(tok)).send(body).expect(201))
      .body as AddedPatient;
  const book = (id: string, body: object = {}, tok = saiyam) =>
    http().post(`/patients/${id}/appointment`).set('Authorization', as(tok)).send(body);
  const queue = async (tok = saiyam): Promise<QueueEntry[]> =>
    (await http().get('/queue').set('Authorization', as(tok)).expect(200)).body as QueueEntry[];
  const added = async (q = '', tok = saiyam): Promise<AddedPatient[]> =>
    (await http().get('/patients/added').query({ q }).set('Authorization', as(tok)).expect(200))
      .body as AddedPatient[];

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
    reviewer = await t.tokenFor('playreview');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  let ravi: AddedPatient;

  it('adds a patient with an N token, phone kept as 10 digits, the doctor as their doctor', async () => {
    ravi = await add(RAVI);
    expect(ravi.patient).toMatchObject({
      token: 'N1',
      fullName: 'Ravi Testpatel',
      sex: 'M',
      ageYears: 47,
      phone: '9825011223',
      primaryDoctorId: seedUuid('user:saiyam'),
      allergies: [],
      conditions: [],
    });
    expect(ravi.today).toBeNull();
    const second = await add(ANITA);
    expect(second.patient).toMatchObject({ token: 'N2', sex: 'O', phone: null });
    const row = await t.db
      .selectFrom('patients')
      .select(['is_seed', 'added_by'])
      .where('id', '=', ravi.patient.id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ is_seed: false, added_by: seedUuid('user:saiyam') });
  });

  it('refuses a bad form and names only the field', async () => {
    const cases: [object, string][] = [
      [{ ...RAVI, fullName: 'R' }, 'fullName'],
      [{ ...RAVI, sex: 'X' }, 'sex'],
      [{ ...RAVI, ageYears: 121 }, 'ageYears'],
      [{ ...RAVI, ageYears: 4.5 }, 'ageYears'],
      [{ ...RAVI, phone: '12345' }, 'phone'],
    ];
    for (const [body, field] of cases) {
      const res = await http().post('/patients').set('Authorization', as(saiyam)).send(body).expect(400);
      expect(res.body.code).toBe('invalid_body');
      expect(res.body.message).toMatch(new RegExp(`^${field} `));
      expect(res.body.message).not.toContain('Testpatel');
    }
  });

  it('is for doctors only', async () => {
    await http().post('/patients').set('Authorization', as(admin)).send(RAVI).expect(403);
    await http().get('/patients/added').set('Authorization', as(admin)).expect(403);
  });

  it('is not in the queue until booked', async () => {
    expect((await queue()).some((q) => q.patient.id === ravi.patient.id)).toBe(false);
  });

  it('books into the next free slot as Not arrived, then refuses a second booking today', async () => {
    const res = await book(ravi.patient.id, { reason: 'Abdominal pain' }).expect(201);
    const booked = res.body as AddedPatient;
    expect(booked.today?.status).toBe('not_arrived');
    const at = Date.parse(booked.today!.appointmentAt);
    expect(at % (15 * 60_000)).toBe(0);
    expect(at).toBeGreaterThanOrEqual(Date.now() - 15 * 60_000);

    const entry = (await queue()).find((q) => q.patient.id === ravi.patient.id);
    expect(entry).toMatchObject({
      reason: 'Abdominal pain',
      status: 'not_arrived',
      isMine: true,
      checkedInAt: null,
    });

    const again = await book(ravi.patient.id).expect(409);
    expect(again.body.code).toBe('already_booked');
  });

  it('books an arrived patient as Waiting at the time given, not on a slot already taken', async () => {
    const anita = (await added('samplewala'))[0]!;
    const at = new Date(istMidnight(new Date()).getTime() + 23 * 3_600_000); // 23:00 IST today
    const res = await book(anita.patient.id, { appointmentAt: at.toISOString(), arrived: true }).expect(201);
    expect((res.body as AddedPatient).today).toEqual({ status: 'waiting', appointmentAt: at.toISOString() });
    const entry = (await queue()).find((q) => q.patient.id === anita.patient.id);
    expect(entry).toMatchObject({ status: 'waiting', reason: 'Consult' });
    expect(entry?.checkedInAt).not.toBeNull();

    const third = await add({ fullName: 'Third Sample', sex: 'F', ageYears: 5 });
    const ravisSlot = (await added('ravi'))[0]!.today!.appointmentAt;
    const thirdRes = await book(third.patient.id).expect(201);
    expect((thirdRes.body as AddedPatient).today!.appointmentAt).not.toBe(ravisSlot);
  });

  it('refuses times on another day', async () => {
    const p = await add({ fullName: 'Tomorrow Sample', sex: 'F', ageYears: 30 });
    const tomorrow = new Date(istMidnight(new Date()).getTime() + 36 * 3_600_000);
    const res = await book(p.patient.id, { appointmentAt: tomorrow.toISOString() }).expect(400);
    expect(res.body.message).toMatch(/today/);
  });

  it('finds my added patients by name or phone digits, newest first, with today’s booking', async () => {
    expect((await added('9825')).map((a) => a.patient.token)).toEqual(['N1']);
    expect((await added('TESTPATEL')).map((a) => a.today?.status)).toEqual(['not_arrived']);
    const all = await added();
    expect(all.map((a) => a.patient.token)).toEqual(['N4', 'N3', 'N2', 'N1']);
    // Built-in patients are not "added": they never show here.
    expect((await added('G1')).length).toBe(0);
  });

  it('keeps each doctor’s added patients to that doctor, and refuses booking another’s or a built-in patient', async () => {
    expect(await added('', samradnyee)).toEqual([]);
    const other = await book(ravi.patient.id, {}, samradnyee).expect(403);
    expect(other.body.code).toBe('not_your_patient');
    const builtIn = await book(seedUuid('patient:G1')).expect(409);
    expect(builtIn.body.code).toBe('not_added');
    await book('7b0c4b6e-6a4b-4f4e-9d36-2a6f0f6f0f6f').expect(404);
  });

  it('keeps the review account and the clinic apart', async () => {
    const r = await add({ fullName: 'Review Sample', sex: 'M', ageYears: 40 }, reviewer);
    await book(r.patient.id, { arrived: true }, reviewer).expect(201);
    expect((await queue(reviewer)).some((q) => q.patient.id === r.patient.id)).toBe(true);
    expect((await queue()).some((q) => q.patient.id === r.patient.id)).toBe(false);
    await book(r.patient.id).expect(404);
    expect((await added('', reviewer)).map((a) => a.patient.id)).toEqual([r.patient.id]);
  });

  it('Reset queue leaves added patients’ bookings alone; Clear test visits keeps the patients', async () => {
    const before = (await added('ravi'))[0]!.today;
    await resetQueue(t.db);
    expect((await added('ravi'))[0]!.today).toEqual(before);

    await http().post('/admin/test-visits/clear').set('Authorization', as(admin)).expect(200);
    expect((await added()).length).toBe(4);
  });

  it('drops off the queue after the day it was booked for', async () => {
    await t.db
      .updateTable('queue_entries')
      .set({ appointment_at: new Date(istMidnight(new Date()).getTime() - 3_600_000) })
      .where('patient_id', '=', ravi.patient.id)
      .execute();
    expect((await queue()).some((q) => q.patient.id === ravi.patient.id)).toBe(false);
    expect((await added('ravi'))[0]!.today).toBeNull();
    // ...and can be booked again.
    await book(ravi.patient.id).expect(201);
  });
});
