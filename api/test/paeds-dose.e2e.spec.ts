import request from 'supertest';
import type { MedicineCatalogue, RxLineInput } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

/** DIG-122: children's liquids carry their dose range; signing past a dose warning logs the rule id. */
describe('weight-based dose check (DIG-122)', () => {
  let t: TestApp;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const G5 = seedUuid('patient:G5');
  const V = 'e1b2c3d4-0000-4000-8000-000000000122';
  const L1 = 'e1b2c3d4-0000-4000-8000-0000000001e1';
  const T1 = '2026-12-15T04:05:00.000Z';
  const as = () => ({ Authorization: `Bearer ${saiyam}` });
  const syrup: RxLineInput = {
    id: L1,
    medicineId: 'paracetamol-250-susp',
    route: 'oral',
    medicineGeneric: 'paracetamol 250 mg/5 ml',
    form: 'Oral suspension',
    eye: null,
    dose: '5 ml',
    frequency: '1-1-1-1',
    timing: null,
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

  it('sends the mg/kg/day range and maximums with the catalogue', async () => {
    const c = (await http().get('/medicines').set(as()).expect(200)).body as MedicineCatalogue;
    expect(c.medicines.find((m) => m.id === 'paracetamol-250-susp')).toMatchObject({
      strength: '250 mg/5 ml',
      defaults: { dose: '5 ml' },
      paedsDose: { mgPerKgDay: [30, 60], maxSingleMg: 1000, maxDailyMg: 4000 },
    });
    expect(c.medicines.find((m) => m.id === 'pantoprazole-40-tab')?.paedsDose).toBeUndefined();
  });

  it('keeps an ml dose, and logs a signed-past dose warning as a rule id only', async () => {
    await http()
      .put(`/visits/${V}`)
      .set(as())
      .send({
        patientId: G5,
        diagnoses: [{ kind: 'icd10', icd10Code: 'R50.9', label: 'Fever' }],
        diagnosesClientUpdatedAt: T1,
        rxLines: [syrup],
        rxClientUpdatedAt: T1,
      })
      .expect(200);
    const sign = (rule: string) =>
      http()
        .post(`/visits/${V}/sign`)
        .set(as())
        .send({ overrides: [{ rxLineId: L1, kind: 'dose', rule }] });
    await sign('83 mg/kg/day is above 60').expect(400);
    await sign('dose:high').expect(200);
    const rows = await t.db.selectFrom('rx_overrides').selectAll().where('visit_id', '=', V).execute();
    expect(rows).toEqual([expect.objectContaining({ rx_line_id: L1, kind: 'dose', rule: 'dose:high' })]);
    const line = await t.db
      .selectFrom('rx_lines')
      .select(['dose', 'frequency'])
      .where('id', '=', L1)
      .executeTakeFirst();
    expect(line).toEqual({ dose: '5 ml', frequency: '1-1-1-1' });
  });
});
