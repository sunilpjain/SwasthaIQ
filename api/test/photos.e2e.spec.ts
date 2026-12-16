import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'kysely';
import request from 'supertest';
import type { VisitPhoto } from '@swasthyaiq/shared';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** DIG-94: photos on a visit (fundus, slit-lamp, a photo of a sketch), kept with the record. */

const JPG = readFileSync(join(__dirname, 'fixtures', 'lab-reports', 'files', 'LR02.jpg'));
const PDF = readFileSync(join(__dirname, 'fixtures', 'lab-reports', 'files', 'LR01.pdf'));
const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

describe('visit photos (DIG-94)', () => {
  let t: TestApp;
  let samradnyee: string;
  let saiyam: string;
  let admin: string;
  const E1 = seedUuid('patient:E1');
  const http = () => request(t.app.getHttpServer());

  async function draftVisit(tok = samradnyee, patientId = E1): Promise<string> {
    const id = randomUUID();
    await http().put(`/visits/${id}`).set('Authorization', `Bearer ${tok}`).send({ patientId }).expect(200);
    return id;
  }

  const upload = (
    visitId: string,
    tok: string,
    fields: Record<string, string> = { photoType: 'fundus', eye: 'OD' },
    file: Buffer | null = JPG,
  ) => {
    let req = http().post(`/visits/${visitId}/photos`).set('Authorization', `Bearer ${tok}`);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    if (file) req = req.attach('files', file, 'photo.jpg');
    return req;
  };

  const list = async (visitId: string, tok = samradnyee) =>
    (await http().get(`/visits/${visitId}/photos`).set('Authorization', `Bearer ${tok}`).expect(200))
      .body as VisitPhoto[];

  async function sign(visitId: string, minutesAgo = 1) {
    await t.db
      .updateTable('visits')
      .set({ status: 'signed', signed_at: new Date(Date.now() - minutesAgo * 60_000) })
      .where('id', '=', visitId)
      .execute();
  }

  beforeAll(async () => {
    t = await startApp();
    samradnyee = await t.tokenFor('samradnyee');
    saiyam = await t.tokenFor('saiyam');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('keeps a typed photo with the visit, once per upload, under ids only', async () => {
    const visitId = await draftVisit();
    const clientUploadId = randomUUID();
    const photo = (
      await upload(visitId, samradnyee, { photoType: 'fundus', eye: 'OD', clientUploadId }).expect(201)
    ).body as VisitPhoto;
    expect(photo).toMatchObject({
      visitId,
      patientId: E1,
      photoType: 'fundus',
      eye: 'OD',
      mimeType: 'image/jpeg',
      bytes: JPG.length,
      addedAfterSigning: false,
      canRemove: true,
    });

    // A retry after a lost response is stored once.
    const again = (await upload(visitId, samradnyee, { photoType: 'fundus', clientUploadId }).expect(201))
      .body as VisitPhoto;
    expect(again.id).toBe(photo.id);
    expect((await list(visitId)).map((p) => p.id)).toEqual([photo.id]);

    // The private bucket key holds ids only.
    const keys = [...t.files.files.keys()].filter((k) => k.includes(photo.id));
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(new RegExp(`^patients/${ID}/photos/${ID}\\.jpg$`));

    // The other doctor sees it in the visit history, and opens it full screen; cannot remove it.
    const theirs = await list(visitId, saiyam);
    expect(theirs[0]).toMatchObject({ id: photo.id, canRemove: false });
    const file = await http()
      .get(`/reports/${photo.id}/file`)
      .set('Authorization', `Bearer ${saiyam}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(file.headers['content-type']).toMatch(/image\/jpeg/);
    expect((file.body as Buffer).equals(JPG)).toBe(true);
    expect(file.headers['content-disposition']).not.toMatch(/[A-Z][a-z]+ [A-Z][a-z]+/); // no names

    const audit = await t.db
      .selectFrom('audit_log')
      .select(['action', 'entity_id'])
      .where('action', '=', 'photo.upload')
      .execute();
    expect(audit.length).toBeGreaterThanOrEqual(2);
    expect(audit.every((a) => a.entity_id === visitId)).toBe(true);
  });

  it('removes a photo from a draft; only the visit’s own doctor', async () => {
    const visitId = await draftVisit();
    const photo = (await upload(visitId, samradnyee, { photoType: 'sketch' }).expect(201)).body as VisitPhoto;
    expect(photo.eye).toBeNull();

    await http().delete(`/photos/${photo.id}`).set('Authorization', `Bearer ${saiyam}`).expect(403);
    await http().delete(`/photos/${photo.id}`).set('Authorization', `Bearer ${samradnyee}`).expect(204);
    expect(await list(visitId)).toEqual([]);
    await http().delete(`/photos/${photo.id}`).set('Authorization', `Bearer ${samradnyee}`).expect(404);
  });

  it('adds photos after signing, marked as added later, and never removes them', async () => {
    const visitId = await draftVisit();
    const before = (await upload(visitId, samradnyee, { photoType: 'slit_lamp', eye: 'OS' }).expect(201))
      .body as VisitPhoto;
    await sign(visitId, 0);

    const after = (await upload(visitId, samradnyee, { photoType: 'fundus', eye: 'OU' }).expect(201))
      .body as VisitPhoto;
    expect(after).toMatchObject({ addedAfterSigning: true, canRemove: false });
    const photos = await list(visitId);
    expect(photos.map((p) => [p.id, p.addedAfterSigning, p.canRemove])).toEqual([
      [before.id, false, false],
      [after.id, true, false],
    ]);

    const res = await http()
      .delete(`/photos/${before.id}`)
      .set('Authorization', `Bearer ${samradnyee}`)
      .expect(409);
    expect(res.body).toMatchObject({ code: 'visit_signed' });

    // The database refuses too, outside the admin "Clear test visits" action.
    await expect(t.db.deleteFrom('attachments').where('id', '=', before.id).execute()).rejects.toThrow(
      /cannot be removed/,
    );
    await t.db.transaction().execute(async (trx) => {
      await sql`SET LOCAL swasthyaiq.allow_test_clear = 'on'`.execute(trx);
      await trx.deleteFrom('attachments').where('id', '=', after.id).execute();
    });
    expect((await list(visitId)).map((p) => p.id)).toEqual([before.id]);
  });

  it.each<[string, Record<string, string>, Buffer | null, number, string]>([
    ['unknown type', { photoType: 'mri' }, JPG, 400, 'bad_photo_type'],
    ['unknown eye', { photoType: 'fundus', eye: 'LE' }, JPG, 400, 'bad_eye'],
    ['bad upload id', { photoType: 'fundus', clientUploadId: 'x' }, JPG, 400, 'bad_client_upload_id'],
    ['no file', { photoType: 'fundus' }, null, 400, 'no_file'],
    ['a PDF', { photoType: 'sketch' }, PDF, 400, 'unsupported_file'],
  ])('refuses %s', async (_name, fields, file, status, code) => {
    const visitId = await draftVisit();
    const res = await upload(visitId, samradnyee, fields, file).expect(status);
    expect(res.body).toMatchObject({ code });
  });

  it('takes photos only from the visit’s own doctor', async () => {
    const visitId = await draftVisit();
    const res = await upload(visitId, saiyam).expect(403);
    expect(res.body).toMatchObject({ code: 'not_your_visit' });
    await upload(visitId, admin).expect(403);
    await upload(randomUUID(), samradnyee).expect(404);
  });

  it('DIG-127: keeps X-ray, wound, USG report and ECG photos', async () => {
    const visitId = await draftVisit();
    for (const photoType of ['xray', 'wound', 'usg_report', 'ecg']) {
      const p = (await upload(visitId, samradnyee, { photoType }).expect(201)).body as VisitPhoto;
      expect(p.photoType).toBe(photoType);
    }
  });

  describe('clinical photos by body site (DIG-132)', () => {
    const E2 = seedUuid('patient:E2');
    const forPatient = (site?: string, tok = samradnyee) =>
      http()
        .get(`/patients/${E2}/photos${site ? `?site=${site}` : ''}`)
        .set('Authorization', `Bearer ${tok}`);

    it('keeps a clinical photo with its body site and side', async () => {
      const visitId = await draftVisit(samradnyee, E2);
      const photo = (
        await upload(visitId, samradnyee, {
          photoType: 'clinical',
          bodySite: 'forearm',
          side: 'right',
        }).expect(201)
      ).body as VisitPhoto;
      expect(photo).toMatchObject({ photoType: 'clinical', bodySite: 'forearm', side: 'right', eye: null });
    });

    it('error: a clinical photo needs a site from the list; other types have none', async () => {
      const visitId = await draftVisit(samradnyee, E2);
      expect((await upload(visitId, samradnyee, { photoType: 'clinical' }).expect(400)).body.code).toBe(
        'body_site_needed',
      );
      expect(
        (await upload(visitId, samradnyee, { photoType: 'clinical', bodySite: 'groin' }).expect(400)).body
          .code,
      ).toBe('bad_body_site');
      expect(
        (
          await upload(visitId, samradnyee, { photoType: 'clinical', bodySite: 'face', side: 'top' }).expect(
            400,
          )
        ).body.code,
      ).toBe('bad_side');
      expect(
        (await upload(visitId, samradnyee, { photoType: 'sketch', bodySite: 'face' }).expect(400)).body.code,
      ).toBe('body_site_clinical_only');
    });

    it('lists one site across visits, oldest visit first, with visit dates', async () => {
      const older = await draftVisit(samradnyee, E2);
      await t.db.updateTable('visits').set({ visit_date: '2026-10-01' }).where('id', '=', older).execute();
      await upload(older, samradnyee, { photoType: 'clinical', bodySite: 'forearm', side: 'right' }).expect(
        201,
      );
      await sign(older, 60 * 24 * 60);
      const newer = await draftVisit(samradnyee, E2);
      await upload(newer, samradnyee, { photoType: 'clinical', bodySite: 'scalp' }).expect(201);
      await upload(newer, samradnyee, { photoType: 'sketch' }).expect(201);

      const all = (await forPatient().expect(200)).body as { photoType: string }[];
      expect(all.some((p) => p.photoType === 'sketch')).toBe(true);
      const forearm = (await forPatient('forearm').expect(200)).body as {
        visitDate: string;
        bodySite: string;
      }[];
      expect(forearm.length).toBeGreaterThanOrEqual(2);
      expect(forearm.every((p) => p.bodySite === 'forearm')).toBe(true);
      expect(forearm[0]?.visitDate).toBe('2026-10-01');
      expect(forearm.map((p) => p.visitDate)).toEqual([...forearm.map((p) => p.visitDate)].sort());
      // Any doctor can compare; the admin can't, and the site must be on the list.
      await forPatient('forearm', saiyam).expect(200);
      await forPatient('forearm', admin).expect(403);
      await forPatient('groin').expect(400);
      await http()
        .get(`/patients/${randomUUID()}/photos`)
        .set('Authorization', `Bearer ${samradnyee}`)
        .expect(404);
    });
  });
});
