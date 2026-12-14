import request from 'supertest';
import {
  addMonths,
  eddFromLmp,
  type PatientDetail,
  type Pregnancy,
  type PregnancyInput,
  type SummaryDocument,
} from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';
import { istToday } from '../src/visits/visits.service';

/** DIG-125: pregnancy record, the banner for every doctor, and the printed line. */
describe('pregnancy (DIG-125)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let admin: string;
  let id = '';
  const http = () => request(t.app.getHttpServer());
  const G5 = seedUuid('patient:G5'); // female
  const G1 = seedUuid('patient:G1'); // male
  const V = 'd1b2c3d4-0000-4000-8000-000000000125';
  const today = istToday(new Date());
  const daysAgo = (n: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const body = (o: Partial<PregnancyInput> = {}): PregnancyInput => ({
    lmp: daysAgo(170),
    scanEdd: null,
    gravida: 2,
    para: 1,
    living: 1,
    abortions: 0,
    normalDeliveries: 0,
    caesareanDeliveries: 1,
    riskFlags: ['Previous caesarean'],
    riskOther: null,
    ...o,
  });
  const base = `/patients/${G5}/pregnancies`;
  const detail = async (token = saiyam) =>
    (await http().get(`/patients/${G5}`).set(as(token)).expect(200)).body as PatientDetail;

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

  it('error: refuses bad input without echoing it, a male patient and the admin role', async () => {
    const msg = async (o: object) =>
      (await http().post(base).set(as(saiyam)).send(o).expect(400)).body.message as string;
    expect(await msg(body({ lmp: null }))).toBe('lmp or scanEdd is needed');
    expect(await msg(body({ lmp: daysAgo(-3) }))).toBe('lmp must not be in the future');
    expect(await msg(body({ lmp: daysAgo(400) }))).toBe('lmp must be within the last 45 weeks');
    expect(await msg(body({ lmp: '2026-02-30' }))).toBe('lmp must be an ISO date (YYYY-MM-DD)');
    expect(await msg(body({ gravida: 0 }))).toBe('gravida must be a whole number 1–20');
    expect(await msg(body({ riskFlags: ['Smoker' as never] }))).toMatch(/^riskFlags must each be one of/);
    const male = await http().post(`/patients/${G1}/pregnancies`).set(as(saiyam)).send(body()).expect(409);
    expect(male.body.code).toBe('not_female');
    await http().post(base).set(as(admin)).send(body()).expect(403);
  });

  it('records a pregnancy; every doctor sees it, with the EDD worked out', async () => {
    const p = (await http().post(base).set(as(saiyam)).send(body()).expect(201)).body as Pregnancy;
    id = p.id;
    expect(p).toMatchObject({ gravida: 2, outcome: null, breastfeedingUntil: null });
    expect(p.edd).toBe(eddFromLmp(daysAgo(170)));
    for (const token of [saiyam, samradnyee]) {
      const d = await detail(token);
      expect(d.pregnancy?.state).toBe('pregnant');
      expect(d.pregnancy?.pregnancy.id).toBe(id);
    }
    const again = await http().post(base).set(as(saiyam)).send(body()).expect(409);
    expect(again.body.code).toBe('pregnancy_ongoing');
  });

  it('corrects the ongoing pregnancy; a scan EDD is used instead of the LMP', async () => {
    const scanEdd = daysAgo(-110);
    const p = (
      await http()
        .put(`${base}/${id}`)
        .set(as(saiyam))
        .send(body({ scanEdd, riskFlags: ['Other'], riskOther: 'Thyroid' }))
        .expect(200)
    ).body as Pregnancy;
    expect(p.edd).toBe(scanEdd);
    expect(p.riskOther).toBe('Thyroid');
  });

  it('prints the pregnancy line on the visit summary, first and required', async () => {
    await http().put(`/visits/${V}`).set(as(saiyam)).send({ patientId: G5, followUp: null }).expect(200);
    const doc = (await http().get(`/visits/${V}/summary`).set(as(saiyam)).expect(200))
      .body as SummaryDocument;
    expect(doc.sections[0]).toEqual({
      id: 'pregnancy',
      title: 'Pregnancy',
      lines: [expect.stringMatching(/^Pregnant · 24 w 2 d · EDD .+ · G2 P1 L1 A0 · Risk: Thyroid$/)],
      required: true,
    });
  });

  it('ends with a delivery: breastfeeding for 6 months, until the doctor ends it', async () => {
    const endedOn = daysAgo(1);
    const p = (
      await http()
        .post(`${base}/${id}/end`)
        .set(as(saiyam))
        .send({ outcome: 'delivered', endedOn })
        .expect(201)
    ).body as Pregnancy;
    expect(p).toMatchObject({ outcome: 'delivered', endedOn, breastfeedingUntil: addMonths(endedOn, 6) });
    expect((await detail()).pregnancy?.state).toBe('breastfeeding');
    await http()
      .post(`${base}/${id}/end`)
      .set(as(saiyam))
      .send({ outcome: 'delivered', endedOn })
      .expect(404);

    await http().post(`${base}/${id}/stop-breastfeeding`).set(as(saiyam)).expect(201);
    expect((await detail()).pregnancy).toBeNull();
    await http().post(`${base}/${id}/stop-breastfeeding`).set(as(saiyam)).expect(404);
  });

  it('error: refuses a bad outcome or a future end date', async () => {
    const fresh = (
      await http()
        .post(base)
        .set(as(saiyam))
        .send(body({ lmp: daysAgo(30) }))
        .expect(201)
    ).body as Pregnancy;
    const end = (o: object) => http().post(`${base}/${fresh.id}/end`).set(as(saiyam)).send(o).expect(400);
    expect((await end({ outcome: 'lost', endedOn: today })).body.message).toBe(
      'outcome must be one of delivered, miscarriage, termination',
    );
    expect((await end({ outcome: 'miscarriage', endedOn: daysAgo(-1) })).body.message).toBe(
      'endedOn must not be in the future',
    );
    const p = (
      await http()
        .post(`${base}/${fresh.id}/end`)
        .set(as(saiyam))
        .send({ outcome: 'miscarriage', endedOn: today })
        .expect(201)
    ).body as Pregnancy;
    expect(p.breastfeedingUntil).toBeNull();
  });
});
