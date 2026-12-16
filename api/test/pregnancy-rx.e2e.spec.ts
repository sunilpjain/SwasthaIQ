import request from 'supertest';
import type { MedicineCatalogue, RxLineInput } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** DIG-126: the catalogue carries the rule; signing past the warning logs the rule id only. */
describe('pregnancy and breastfeeding Rx warning (DIG-126)', () => {
  let t: TestApp;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const G5 = seedUuid('patient:G5');
  const V = 'e1b2c3d4-0000-4000-8000-000000000126';
  const L1 = 'e1b2c3d4-0000-4000-8000-0000000000e1';
  const T1 = '2026-12-14T04:05:00.000Z';
  const as = () => ({ Authorization: `Bearer ${saiyam}` });
  const diclo: RxLineInput = {
    id: L1,
    medicineId: 'diclofenac-50-tab',
    route: 'oral',
    medicineGeneric: 'diclofenac 50 mg',
    form: 'Tablet',
    eye: null,
    dose: '1',
    frequency: 'SOS',
    timing: 'after food',
    duration: '3 days',
    taper: null,
    instructionsEn: null,
    instructionsLocal: null,
    instructionsLanguage: null,
  };

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('sends each medicine’s pregnancy rule with the catalogue', async () => {
    const c = (await http().get('/medicines').set(as()).expect(200)).body as MedicineCatalogue;
    expect(c.medicines.find((m) => m.id === 'diclofenac-50-tab')?.pregnancyRule).toBe('nsaid');
  });

  it('logs a signed-past pregnancy warning as a rule id, and refuses clinical text', async () => {
    await http()
      .put(`/visits/${V}`)
      .set(as())
      .send({
        patientId: G5,
        diagnoses: [{ kind: 'icd10', icd10Code: 'M54.5', label: 'Low back pain' }],
        diagnosesClientUpdatedAt: T1,
        rxLines: [diclo],
        rxClientUpdatedAt: T1,
      })
      .expect(200);
    const sign = (rule: string) =>
      http()
        .post(`/visits/${V}/sign`)
        .set(as())
        .send({ overrides: [{ rxLineId: L1, kind: 'pregnancy', rule }] });
    await sign('NSAID: avoid after 20 weeks').expect(400);
    await sign('pregnancy:nsaid:avoid').expect(200);
    const rows = await t.db.selectFrom('rx_overrides').selectAll().where('visit_id', '=', V).execute();
    expect(rows).toEqual([
      expect.objectContaining({ rx_line_id: L1, kind: 'pregnancy', rule: 'pregnancy:nsaid:avoid' }),
    ]);
  });
});
