import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { PatientReport, VisitScan } from '@swasthyaiq/shared';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** DIG-62: pages scanned in a consult are kept with the visit. */

const FILES = join(__dirname, 'fixtures', 'lab-reports', 'files');
const JPG = readFileSync(join(FILES, 'LR02.jpg'));

describe('visit scans (DIG-62)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let admin: string;
  const http = () => request(t.app.getHttpServer());
  const G3 = seedUuid('patient:G3');

  const upload = (visitId: string, tok: string, pages: number, clientUploadId?: string) => {
    let req = http().post(`/visits/${visitId}/scans`).set('Authorization', `Bearer ${tok}`);
    if (clientUploadId) req = req.field('clientUploadId', clientUploadId);
    for (let i = 0; i < pages; i++) req = req.attach('files', JPG, `scan-${i + 1}.jpg`);
    return req;
  };

  async function draftVisit(): Promise<string> {
    const id = randomUUID();
    await http()
      .put(`/visits/${id}`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ patientId: G3 })
      .expect(200);
    return id;
  }

  beforeAll(async () => {
    t = await startApp(0);
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('keeps the pages as one file on the visit, once per upload, apart from the reports', async () => {
    const visitId = await draftVisit();
    const clientUploadId = randomUUID();
    const first = (await upload(visitId, saiyam, 2, clientUploadId).expect(201)).body as VisitScan;
    expect(first).toMatchObject({ visitId, patientId: G3, pages: 2, createdByName: expect.any(String) });

    // A retry after a lost response is stored once.
    const again = (await upload(visitId, saiyam, 2, clientUploadId).expect(201)).body as VisitScan;
    expect(again.id).toBe(first.id);

    const list = (
      await http().get(`/visits/${visitId}/scans`).set('Authorization', `Bearer ${samradnyee}`).expect(200)
    ).body as VisitScan[];
    expect(list.map((s) => s.id)).toEqual([first.id]);

    const file = await http()
      .get(`/reports/${first.id}/file`)
      .set('Authorization', `Bearer ${saiyam}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(file.headers['content-type']).toMatch(/application\/pdf/);
    expect((file.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');

    // Not a report: the Reports card and its reading leave it alone.
    const reports = (
      await http().get(`/patients/${G3}/reports`).set('Authorization', `Bearer ${saiyam}`).expect(200)
    ).body as PatientReport[];
    expect(reports.some((r) => r.id === first.id)).toBe(false);
    const row = await t.db
      .selectFrom('attachments')
      .select(['kind', 'status', 's3_key'])
      .where('id', '=', first.id)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({ kind: 'scan', status: 'ready' });
    expect(row.s3_key).toBe(`patients/${G3}/scans/${first.id}.pdf`);

    const audit = await t.db
      .selectFrom('audit_log')
      .select(['action', 'entity_id', 'status_code'])
      .where('action', '=', 'scan.upload')
      .where('entity_id', '=', visitId)
      .execute();
    expect(audit.length).toBeGreaterThan(0);
  });

  it('takes one page as it is', async () => {
    const visitId = await draftVisit();
    const scan = (await upload(visitId, saiyam, 1).expect(201)).body as VisitScan;
    expect(scan.pages).toBe(1);
  });

  it('refuses another doctor, the admin, an unknown visit and an empty upload', async () => {
    const visitId = await draftVisit();
    const other = await upload(visitId, samradnyee, 1).expect(403);
    expect(other.body).toMatchObject({ code: 'not_your_visit' });
    await upload(visitId, admin, 1).expect(403);
    const missing = await upload(randomUUID(), saiyam, 1).expect(404);
    expect(missing.body).toMatchObject({ code: 'not_found' });
    const none = await upload(visitId, saiyam, 0).expect(400);
    expect(none.body).toMatchObject({ code: 'no_file' });
    await upload(visitId, saiyam, 1, 'not-a-uuid').expect(400);
    const list = (
      await http().get(`/visits/${visitId}/scans`).set('Authorization', `Bearer ${saiyam}`).expect(200)
    ).body as VisitScan[];
    expect(list).toEqual([]);
  });
});
