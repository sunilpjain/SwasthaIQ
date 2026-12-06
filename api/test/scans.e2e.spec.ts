import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'kysely';
import request from 'supertest';
import type { OcrEngine, OcrLine, PatientReport, ScanReading, VisitScan } from '@swasthyaiq/shared';
import { OcrError, type OcrReader, type OcrResult, type PageImage } from '../src/scans/ocr-engine';
import { pageKey, ScansService } from '../src/scans/scans.service';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** DIG-62: pages scanned in a consult are kept with the visit. DIG-63: and read by OCR. */

/** A stand-in engine: returns its lines, or throws what it is told to, and counts its calls. */
class FakeOcr implements OcrReader {
  calls: PageImage[][] = [];
  fail: OcrError | null = null;
  constructor(
    readonly engine: OcrEngine,
    public lines: OcrLine[],
  ) {}

  async read(pages: PageImage[]): Promise<OcrResult> {
    this.calls.push(pages);
    if (this.fail) throw this.fail;
    return {
      lines: this.lines,
      units: this.engine === 'textract' ? pages.length : 1000,
      unitType: this.engine === 'textract' ? 'pages' : 'tokens',
      costInr: 0.5,
      model: this.engine,
      ms: 5,
    };
  }
}

const TEXTRACT_LINES: OcrLine[] = [
  { page: 1, text: 'C/o pain abdomen', confidence: 0.6 },
  { page: 1, text: 'Tab Pan 40', confidence: 0.5 },
];
const VISION_LINES: OcrLine[] = [
  { page: 1, text: 'C/o pain abdomen 2 days', confidence: 0.95 },
  { page: 1, text: 'Tab Pan 40 OD', confidence: 0.7 },
];

const FILES = join(__dirname, 'fixtures', 'lab-reports', 'files');
const JPG = readFileSync(join(FILES, 'LR02.jpg'));

describe('visit scans (DIG-62)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let admin: string;
  const textract = new FakeOcr('textract', TEXTRACT_LINES);
  const vision = new FakeOcr('vision', VISION_LINES);
  const http = () => request(t.app.getHttpServer());
  const scans = () => t.app.get(ScansService);

  const listScans = async (visitId: string) =>
    (await http().get(`/visits/${visitId}/scans`).set('Authorization', `Bearer ${saiyam}`).expect(200))
      .body as VisitScan[];
  const reading = async (scanId: string) =>
    (await http().get(`/scans/${scanId}/reading`).set('Authorization', `Bearer ${samradnyee}`).expect(200))
      .body as ScanReading;
  const setEngine = (engine: string, tok = admin) =>
    http().put('/admin/settings/ocr-engine').set('Authorization', `Bearer ${tok}`).send({ engine });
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
    t = await startApp(0, { ocrReaders: [textract, vision] });
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
    admin = await t.tokenFor('admin');
  });

  beforeEach(async () => {
    await t.jobs.idle(); // a read left over from the previous test must not count in this one
    textract.calls = [];
    vision.calls = [];
    textract.fail = null;
    vision.fail = null;
    textract.lines = TEXTRACT_LINES;
    vision.lines = VISION_LINES;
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
    await t.jobs.idle();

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
    // The page photos are kept beside the PDF for the OCR engines.
    expect(await t.files.get(pageKey(G3, first.id, 2))).not.toBeNull();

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

  it('reads the pages with both engines, keeps both, and shows the one the rule picks', async () => {
    const visitId = await draftVisit();
    const scan = (await upload(visitId, saiyam, 2).expect(201)).body as VisitScan;
    expect(scan.status).toBe('processing');
    await t.jobs.idle();

    expect(textract.calls).toHaveLength(1);
    expect(textract.calls[0]).toHaveLength(2); // both page photos
    expect(vision.calls).toHaveLength(1);
    const [listed] = await listScans(visitId);
    expect(listed).toMatchObject({
      id: scan.id,
      status: 'ready',
      engine: 'vision',
      lines: 2,
      errorCode: null,
    });

    const r = await reading(scan.id);
    expect(r).toMatchObject({ status: 'ready', engine: 'vision', lines: VISION_LINES });
    expect(r.reads).toEqual([
      {
        engine: 'textract',
        status: 'ok',
        errorCode: null,
        lines: 2,
        meanConfidence: 0.55,
        chosen: false,
        ms: 5,
      },
      {
        engine: 'vision',
        status: 'ok',
        errorCode: null,
        lines: 2,
        meanConfidence: 0.825,
        chosen: true,
        ms: 5,
      },
    ]);

    const usage = await t.db
      .selectFrom('usage_events')
      .select(['event_type', 'unit_type', 'units'])
      .where(sql<boolean>`meta->>'scanId' = ${scan.id}`)
      .orderBy('event_type')
      .execute();
    expect(usage).toEqual([
      { event_type: 'ai.scan_read', unit_type: 'tokens', units: '1000' },
      { event_type: 'ocr.textract', unit_type: 'pages', units: '2' },
    ]);
  });

  it('uses the one engine the admin forces', async () => {
    await setEngine('textract', saiyam).expect(403);
    await setEngine('tesseract').expect(400);
    expect((await setEngine('textract').expect(200)).body).toEqual({ engine: 'textract' });
    expect(
      (await http().get('/admin/settings/ocr-engine').set('Authorization', `Bearer ${admin}`).expect(200))
        .body,
    ).toEqual({ engine: 'textract' });
    try {
      const visitId = await draftVisit();
      const scan = (await upload(visitId, saiyam, 1).expect(201)).body as VisitScan;
      await t.jobs.idle();
      expect(vision.calls).toHaveLength(0);
      const r = await reading(scan.id);
      expect(r).toMatchObject({ status: 'ready', engine: 'textract', lines: TEXTRACT_LINES });
      expect(r.reads.map((x) => x.engine)).toEqual(['textract']);
    } finally {
      await setEngine('both').expect(200);
    }
  });

  it('shows the other engine when one fails for good', async () => {
    vision.fail = new OcrError('refusal', true);
    const visitId = await draftVisit();
    const scan = (await upload(visitId, saiyam, 1).expect(201)).body as VisitScan;
    await t.jobs.idle();
    const r = await reading(scan.id);
    expect(r).toMatchObject({ status: 'ready', engine: 'textract' });
    expect(r.reads.find((x) => x.engine === 'vision')).toMatchObject({
      status: 'failed',
      errorCode: 'refusal',
    });
  });

  it('tries 3 times when reading may pass, without paying twice for a reading it has', async () => {
    textract.fail = new OcrError('textract_unavailable', false);
    vision.lines = [];
    const visitId = await draftVisit();
    const scan = (await upload(visitId, saiyam, 1).expect(201)).body as VisitScan;
    await t.jobs.idle(); // try 1: left for the queue to retry
    expect((await listScans(visitId))[0]?.status).toBe('processing');

    // The queue's second try: Textract is back.
    textract.fail = null;
    await scans().handle({ type: 'read-scan', attachmentId: scan.id });
    expect((await reading(scan.id)).engine).toBe('textract');
    expect(vision.calls).toHaveLength(1); // it read nothing, but the reading stands: not run again
  });

  it('reports an error to the app after the third try', async () => {
    textract.fail = new OcrError('textract_unavailable', false);
    vision.fail = new OcrError('vision_unavailable', false);
    const visitId = await draftVisit();
    const scan = (await upload(visitId, saiyam, 1).expect(201)).body as VisitScan;
    await t.jobs.idle(); // try 1
    const job = { type: 'read-scan' as const, attachmentId: scan.id };
    await expect(scans().handle(job)).rejects.toThrow('retried'); // try 2
    await scans().handle(job); // try 3: gives up
    expect(textract.calls).toHaveLength(3);

    const [listed] = await listScans(visitId);
    expect(listed).toMatchObject({ status: 'failed', errorCode: 'read_failed', engine: null, lines: null });
    await scans().handle(job); // a late duplicate does nothing
    expect(textract.calls).toHaveLength(3);
  });

  it('says so when no text is found', async () => {
    textract.lines = [];
    vision.lines = [];
    const visitId = await draftVisit();
    const scan = (await upload(visitId, saiyam, 1).expect(201)).body as VisitScan;
    await t.jobs.idle();
    expect(await reading(scan.id)).toMatchObject({ status: 'failed', errorCode: 'no_text', lines: [] });
  });

  it('refuses a PDF as scanned pages', async () => {
    const visitId = await draftVisit();
    const res = await http()
      .post(`/visits/${visitId}/scans`)
      .set('Authorization', `Bearer ${saiyam}`)
      .attach('files', Buffer.from('%PDF-1.4\n%%EOF'), 'scan.pdf')
      .expect(400);
    expect(res.body).toMatchObject({ code: 'unsupported_file' });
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
