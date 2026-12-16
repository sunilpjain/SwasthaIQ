import request from 'supertest';
import {
  doseRows,
  istToday,
  type AddedPatient,
  type ImmunisationRecord,
  type PatientDetail,
  type SummaryDocument,
} from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** YYYY-MM-DD, `days` before today in India. */
const daysAgo = (days: number): string => istToday(new Date(Date.now() - days * 86_400_000));

/** DIG-120: vaccine records against the IAP schedule; signed-visit doses are read-only. */
describe('immunisation record (DIG-120)', () => {
  let t: TestApp;
  let saiyam: string;
  let child: AddedPatient['patient'];
  let base: string;
  const http = () => request(t.app.getHttpServer());
  const as = () => ({ Authorization: `Bearer ${saiyam}` });
  const V = 'c1b2c3d4-0000-4000-8000-000000000120';

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    // A fictitious sample child, born 300 days ago.
    child = (
      (
        await http()
          .post('/patients')
          .set(as())
          .send({ fullName: 'Baby Testvaccine', sex: 'F', dateOfBirth: daysAgo(300) })
          .expect(201)
      ).body as AddedPatient
    ).patient;
    base = `/patients/${child.id}/immunisations`;
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('records doses given here and elsewhere; the patient summary carries them', async () => {
    const bcg = (
      await http()
        .post(base)
        .set(as())
        .send({ doseId: 'bcg', givenOn: daysAgo(299), elsewhere: true })
        .expect(201)
    ).body as ImmunisationRecord;
    expect(bcg).toMatchObject({
      doseId: 'bcg',
      elsewhere: true,
      locked: false,
      source: 'typed',
      visitId: null,
    });
    await http()
      .post(base)
      .set(as())
      .send({ doseId: 'dtp-1', givenOn: daysAgo(250), brand: 'Brand X', batch: 'B12' })
      .expect(201);
    // One current record per dose.
    const dup = await http()
      .post(base)
      .set(as())
      .send({ doseId: 'bcg', givenOn: daysAgo(299) })
      .expect(409);
    expect(dup.body.code).toBe('dose_recorded');

    const d = (await http().get(`/patients/${child.id}`).set(as()).expect(200)).body as PatientDetail;
    expect(d.immunisations.map((r) => r.doseId)).toEqual(['bcg', 'dtp-1']);
    const rows = doseRows(child as { sex: 'F'; dateOfBirth: string }, d.immunisations, istToday());
    expect(rows.find((r) => r.dose.id === 'bcg')?.status).toBe('given');
    expect(rows.find((r) => r.dose.id === 'ipv-1')?.status).toBe('overdue');
  });

  it('edits and deletes a dose while it is not locked', async () => {
    const rec = (
      await http()
        .post(base)
        .set(as())
        .send({ doseId: 'opv-0', givenOn: daysAgo(299) })
        .expect(201)
    ).body as ImmunisationRecord;
    const changed = (
      await http()
        .put(`${base}/${rec.id}`)
        .set(as())
        .send({ doseId: 'opv-0', givenOn: daysAgo(298), batch: 'X1' })
        .expect(200)
    ).body as ImmunisationRecord;
    expect(changed).toMatchObject({ givenOn: daysAgo(298), batch: 'X1' });
    await http().delete(`${base}/${rec.id}`).set(as()).expect(204);
    await http().delete(`${base}/${rec.id}`).set(as()).expect(404);
  });

  it('locks a dose recorded in a visit once the visit is signed; a correction replaces it', async () => {
    await http()
      .put(`/visits/${V}`)
      .set(as())
      .send({
        patientId: child.id,
        diagnoses: [{ kind: 'icd10', icd10Code: 'Z23', label: 'Encounter for immunization' }],
        diagnosesClientUpdatedAt: '2026-12-14T04:05:00.000Z',
      })
      .expect(200);
    const rec = (
      await http().post(base).set(as()).send({ doseId: 'mmr-1', givenOn: istToday(), visitId: V }).expect(201)
    ).body as ImmunisationRecord;
    await http().post(`/visits/${V}/sign`).set(as()).send({}).expect(200);

    const list = (await http().get(base).set(as()).expect(200)).body as ImmunisationRecord[];
    expect(list.find((r) => r.id === rec.id)?.locked).toBe(true);
    const locked = await http()
      .put(`${base}/${rec.id}`)
      .set(as())
      .send({ doseId: 'mmr-1', givenOn: daysAgo(1) })
      .expect(409);
    expect(locked.body.code).toBe('immunisation_locked');
    await http().delete(`${base}/${rec.id}`).set(as()).expect(409);
    // The database refuses too, whatever the route.
    await expect(t.db.deleteFrom('immunisations').where('id', '=', rec.id).execute()).rejects.toThrow(
      /read-only/,
    );
    // A dose can't be recorded into a signed visit.
    await http().post(base).set(as()).send({ doseId: 'tcv', givenOn: istToday(), visitId: V }).expect(409);

    await http()
      .post(`${base}/${rec.id}/correct`)
      .set(as())
      .send({ givenOn: daysAgo(1) })
      .expect(400);
    const fixed = (
      await http()
        .post(`${base}/${rec.id}/correct`)
        .set(as())
        .send({ reason: 'Wrong date', givenOn: daysAgo(1) })
        .expect(201)
    ).body as ImmunisationRecord;
    expect(fixed).toMatchObject({
      replaces: rec.id,
      reason: 'Wrong date',
      givenOn: daysAgo(1),
      removed: false,
    });
    const again = await http()
      .post(`${base}/${rec.id}/correct`)
      .set(as())
      .send({ reason: 'x', removed: true })
      .expect(409);
    expect(again.body.code).toBe('already_corrected');
    const gone = (
      await http()
        .post(`${base}/${fixed.id}/correct`)
        .set(as())
        .send({ reason: 'Not given after all', removed: true })
        .expect(201)
    ).body as ImmunisationRecord;
    expect(gone.removed).toBe(true);
  });

  it('prints "Vaccines due" for paediatrics, optional, and not for other doctors', async () => {
    const summary = async () =>
      ((await http().get(`/visits/${V}/summary`).set(as()).expect(200)).body as SummaryDocument).sections;
    expect((await summary()).some((s) => s.id === 'vaccines-due')).toBe(false);
    await t.db
      .updateTable('users')
      .set({ specialty: 'paediatrics' })
      .where('id', '=', seedUuid('user:saiyam'))
      .execute();
    try {
      const s = (await summary()).find((x) => x.id === 'vaccines-due');
      expect(s?.title).toBe('Vaccines due');
      expect(s?.required).toBeUndefined();
      expect(s?.lines).toEqual(expect.arrayContaining([expect.stringMatching(/^Overdue: IPV-1 \(from /)]));
      expect(s?.lines.some((l) => l.includes('BCG'))).toBe(false);
    } finally {
      await t.db
        .updateTable('users')
        .set({ specialty: 'gastro' })
        .where('id', '=', seedUuid('user:saiyam'))
        .execute();
    }
  });

  it('error: refuses a dose not in the schedule, a future date, long text or a bad visit id', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ doseId: 'covid-1', givenOn: daysAgo(1) }, 'doseId must be a dose in the schedule'],
      [{ doseId: 'tcv', givenOn: daysAgo(-2) }, 'givenOn must not be in the future'],
      [{ doseId: 'tcv', givenOn: '2026-02-30' }, 'givenOn must be an ISO date (YYYY-MM-DD)'],
      [{ doseId: 'tcv', givenOn: daysAgo(1), brand: 'x'.repeat(81) }, 'brand must be at most 80 characters'],
      [{ doseId: 'tcv', givenOn: daysAgo(1), visitId: 'nope' }, 'visitId must be a UUID'],
      [{ doseId: 'tcv', givenOn: daysAgo(1), source: 'ai' }, 'source must be typed or scanned'],
    ];
    for (const [body, message] of cases) {
      const res = await http().post(base).set(as()).send(body).expect(400);
      expect(res.body.message).toBe(message);
    }
    await http()
      .post(`/patients/${seedUuid('patient:none')}/immunisations`)
      .set(as())
      .send({ doseId: 'tcv', givenOn: daysAgo(1) })
      .expect(404);
  });
});
