import request from 'supertest';
import type {
  PatientDetail,
  RecoveryPlan,
  RecoveryProgress,
  RxLineInput,
  VisitDetail,
} from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** DIG-124: recovery plans (orthopaedics) and left / right / both on diagnoses and Rx lines. */
describe('recovery plans and body side (DIG-124)', () => {
  let t: TestApp;
  let saiyam: string;
  let admin: string;
  let planId = '';
  const http = () => request(t.app.getHttpServer());
  const G5 = seedUuid('patient:G5');
  const V = 'c1b2c3d4-0000-4000-8000-000000000124';
  const T1 = '2026-12-14T04:05:00.000Z';
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const start = (body: object) => http().post(`/patients/${G5}/recovery-plans`).set(as(saiyam)).send(body);
  const detail = async () =>
    (await http().get(`/patients/${G5}`).set(as(saiyam)).expect(200)).body as PatientDetail;
  const field = (key: string, value: string) => ({
    section: 'recovery',
    key,
    value,
    source: 'typed',
    confirmed: true,
    clientUpdatedAt: T1,
  });
  const gel: RxLineInput = {
    id: 'c1b2c3d4-0000-4000-8000-0000000000d1',
    medicineId: null,
    route: null,
    medicineGeneric: 'diclofenac 1%',
    form: 'Gel',
    eye: null,
    side: 'left',
    dose: 'thin layer',
    frequency: '1-0-0-1',
    timing: null,
    duration: '2 weeks',
    taper: null,
    instructionsEn: null,
    instructionsLocal: null,
    instructionsLanguage: null,
  };

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('error: refuses bad plans without echoing them, and the admin role', async () => {
    const msg = async (body: object) => (await start(body).expect(400)).body.message as string;
    expect(await msg({ template: 'knee', startDate: '2026-11-16' })).toBe(
      'template must be one of tkr, thr, acl, fracture, other',
    );
    expect(await msg({ template: 'tkr', startDate: '2099-01-01' })).toBe(
      'startDate must not be in the future',
    );
    expect(await msg({ template: 'tkr', startDate: '16/11/2026' })).toBe(
      'startDate must be an ISO date (YYYY-MM-DD)',
    );
    expect(await msg({ template: 'other', startDate: '2026-11-16' })).toBe('title is needed for "other"');
    expect(await msg({ template: 'tkr', side: 'up', startDate: '2026-11-16' })).toBe(
      'side must be one of left, right, both',
    );
    await http()
      .post(`/patients/${G5}/recovery-plans`)
      .set(as(admin))
      .send({ template: 'tkr', startDate: '2026-11-16' })
      .expect(403);
  });

  it('starts a plan from the template, one open plan per patient', async () => {
    const p = (await start({ template: 'tkr', side: 'right', startDate: '2026-11-16' }).expect(201))
      .body as RecoveryProgress;
    planId = p.plan.id;
    expect(p.plan).toMatchObject({
      title: 'Right TKR',
      side: 'right',
      startDate: '2026-11-16',
      closedOn: null,
    });
    expect(p.milestones.map((m) => [m.id, m.due])).toEqual([
      ['tkr_walker', '2026-11-23'],
      ['tkr_stairs', '2026-11-30'],
      ['tkr_stick', '2026-12-14'],
      ['tkr_rom90', '2026-12-28'],
      ['tkr_fwb', '2026-12-28'],
      ['tkr_work', '2027-02-08'],
    ]);
    expect(p.milestones.every((m) => m.reachedOn === null)).toBe(true);
    const again = await start({ template: 'thr', startDate: '2026-11-20' }).expect(409);
    expect(again.body.code).toBe('recovery_plan_open');
  });

  it('counts what a signed visit reached, and saves the side on diagnoses and Rx lines', async () => {
    await http()
      .put(`/visits/${V}`)
      .set(as(saiyam))
      .send({
        patientId: G5,
        fields: [
          field('plan', planId),
          field('ms_tkr_walker', '2026-11-20'),
          field('rom', '0-80'),
          field('weight_bearing', 'Partial'),
        ],
        diagnoses: [
          { kind: 'icd10', icd10Code: 'M17.1', label: 'Primary osteoarthritis of knee', side: 'right' },
        ],
        diagnosesClientUpdatedAt: T1,
        rxLines: [gel],
        rxClientUpdatedAt: T1,
      })
      .expect(200);
    // A draft counts for nothing yet.
    expect((await detail()).recovery?.milestones[0]?.reachedOn).toBeNull();

    const v = (await http().post(`/visits/${V}/sign`).set(as(saiyam)).expect(200)).body as VisitDetail;
    expect(v.diagnoses[0]?.side).toBe('right');
    expect(v.rxLines[0]?.side).toBe('left');

    const r = (await detail()).recovery!;
    expect(r.milestones[0]).toMatchObject({ id: 'tkr_walker', reachedOn: '2026-11-20', state: 'reached' });
    expect(r.rom).toBe('0–80');
    expect(r.weightBearing).toBe('Partial');
    expect((await detail()).currentMedicines[0]?.lines[0]?.side).toBe('left');
  });

  it('error: refuses a side that is not left, right or both', async () => {
    const res = await http()
      .put(`/visits/${V}`)
      .set(as(saiyam))
      .send({ patientId: G5, rxLines: [{ ...gel, side: 'OD' }], rxClientUpdatedAt: T1 })
      .expect(400);
    expect(res.body.message).toBe('rxLines[0].side must be one of left, right, both');
  });

  it('closes the plan; then there is none, and a new one can start', async () => {
    const closed = (
      await http().post(`/patients/${G5}/recovery-plans/${planId}/close`).set(as(saiyam)).expect(201)
    ).body as RecoveryPlan;
    expect(closed.closedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await detail()).recovery).toBeNull();
    await http().post(`/patients/${G5}/recovery-plans/${planId}/close`).set(as(saiyam)).expect(404);
    await start({ template: 'other', title: 'Left wrist sprain', startDate: '2026-12-01' }).expect(201);
  });
});
