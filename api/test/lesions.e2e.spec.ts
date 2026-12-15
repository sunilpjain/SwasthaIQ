import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { lesionLines, parseLesions } from '@swasthyaiq/shared';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** DIG-133: lesion descriptions are one consult field, saved like any other and locked once signed. */
describe('dermatology lesion descriptions (DIG-133)', () => {
  let t: TestApp;
  let saiyam: string;
  const G5 = seedUuid('patient:G5');
  const http = () => request(t.app.getHttpServer());
  const LINE = 'Plaque, Scale · Erythematous · Symmetrical, Extensor · Arm · Both · 3 cm';
  const lesions = (value: string, at: string) => ({
    section: 'derm',
    key: 'lesions',
    value,
    source: 'dictated',
    confirmed: false,
    clientUpdatedAt: at,
  });
  const put = (id: string, body: object) =>
    http().put(`/visits/${id}`).set('Authorization', `Bearer ${saiyam}`).send(body);

  beforeAll(async () => {
    t = await startApp();
    saiyam = await t.tokenFor('saiyam');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('keeps the lesion lines, unconfirmed when dictated, and reads them back for the note', async () => {
    const id = randomUUID();
    await put(id, { patientId: G5, fields: [lesions(LINE, '2026-12-15T05:00:00.000Z')] }).expect(200);
    const visit = (await http().get(`/visits/${id}`).set('Authorization', `Bearer ${saiyam}`).expect(200))
      .body as { fields: { section: string; key: string; value: string; confirmed: boolean }[] };
    const f = visit.fields.find((x) => x.section === 'derm' && x.key === 'lesions');
    expect(f).toMatchObject({ value: LINE, confirmed: false });
    expect(parseLesions(f!.value)).toHaveLength(1);
    expect(lesionLines({ 'derm.lesions': { value: f!.value } })).toEqual([
      { text: 'Erythematous scaly plaques, symmetrical, extensor · both arms · 3 cm' },
    ]);
  });

  it('error: a signed visit’s lesions can’t be changed', async () => {
    const id = randomUUID();
    await put(id, { patientId: G5, fields: [lesions(LINE, '2026-12-15T05:00:00.000Z')] }).expect(200);
    await t.db
      .updateTable('visits')
      .set({ status: 'signed', signed_at: new Date() })
      .where('id', '=', id)
      .execute();
    const res = await put(id, {
      patientId: G5,
      fields: [lesions('Macule · Face', '2026-12-15T06:00:00.000Z')],
    }).expect(409);
    expect(res.body.code).toBe('visit_signed');
    // The database trigger refuses a direct change too.
    await expect(
      t.db.updateTable('consult_fields').set({ value: 'Macule · Face' }).where('visit_id', '=', id).execute(),
    ).rejects.toThrow();
  });
});
