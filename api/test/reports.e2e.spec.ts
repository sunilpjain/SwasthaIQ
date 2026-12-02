import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { LabHistory, PatientDetail, PatientReport, Trend, VisitDetail } from '@swasthyaiq/shared';
import { LAB_MODEL, type LabReader } from '../src/labs/lab-reader';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** DIG-65: uploading lab and narrative reports, and reading them in the background. */

const FILES = join(__dirname, 'fixtures', 'lab-reports', 'files');
const JPG = readFileSync(join(FILES, 'LR02.jpg'));
const PDF = readFileSync(join(FILES, 'LR01.pdf'));

const fakeReader: LabReader = {
  read: jest.fn().mockResolvedValue({
    model: LAB_MODEL,
    inputTokens: 3800,
    outputTokens: 330,
    ms: 3400,
    raw: {
      lab_name: 'Tapi Pathology Lab',
      report_date: '2026-11-26',
      rows: [
        {
          page: 1,
          section: 'LIVER PANEL',
          test: 'SGPT',
          value: '64',
          unit: 'U/L',
          ref_range: '0–45',
          flag: 'H',
          unclear: false,
        },
        {
          page: 1,
          section: 'LIVER PANEL',
          test: 'GGTP',
          value: '58',
          unit: 'U/L',
          ref_range: '0–55',
          flag: 'H',
          unclear: false,
        },
      ],
      text_blocks: [{ title: 'Remarks', text: 'Repeat sample as advised.' }],
    },
  }),
  summarise: jest.fn().mockResolvedValue({
    model: LAB_MODEL,
    inputTokens: 2500,
    outputTokens: 120,
    ms: 2900,
    raw: {
      report_type: 'USG abdomen',
      report_date: '2026-11-20',
      summary: 'Grade I fatty liver. Gall bladder: single 8 mm calculus, no wall thickening.',
    },
  }),
};

describe('reports upload (DIG-65)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  let admin: string;
  const http = () => request(t.app.getHttpServer());
  const G3 = seedUuid('patient:G3');
  const E2 = seedUuid('patient:E2');

  const upload = (
    patientId: string,
    tok: string,
    fields: Record<string, string>,
    files: { buf: Buffer; name: string }[],
  ) => {
    let req = http().post(`/patients/${patientId}/reports`).set('Authorization', `Bearer ${tok}`);
    for (const [k, v] of Object.entries(fields)) req = req.field(k, v);
    for (const f of files) req = req.attach('files', f.buf, f.name);
    return req;
  };
  const get = async (id: string): Promise<PatientReport> =>
    (await http().get(`/reports/${id}`).set('Authorization', `Bearer ${saiyam}`).expect(200))
      .body as PatientReport;

  beforeAll(async () => {
    t = await startApp(0, { labReader: fakeReader });
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('stores a lab report photo, reads it in the background and keeps the values unconfirmed', async () => {
    const res = await upload(G3, saiyam, { kind: 'lab_report' }, [{ buf: JPG, name: 'r.jpg' }]).expect(201);
    const queued = res.body as PatientReport;
    expect(queued).toMatchObject({ patientId: G3, visitId: null, kind: 'lab_report', pages: 1 });
    expect(['processing', 'ready']).toContain(queued.status);

    await t.jobs.idle();
    const r = await get(queued.id);
    expect(r).toMatchObject({
      status: 'ready',
      errorCode: null,
      reportDate: '2026-11-26',
      createdByName: expect.any(String),
    });
    expect(r.lab).toMatchObject({
      reportDate: '2026-11-26',
      labName: 'Tapi Pathology Lab',
      confirmed: false,
      // Tables kept as text come back with the report (2 Dec).
      textBlocks: [{ title: 'Remarks', text: 'Repeat sample as advised.' }],
    });
    expect(r.lab?.values.map((v) => [v.code, v.value, v.flag, v.abnormal])).toEqual([
      ['ALT', '64', 'H', true],
      ['GGT', '58', 'H', true],
    ]);

    // Stored privately under ids, with the photo kept as it is.
    const key = [...t.files.files.keys()].find((k) => k.includes(queued.id));
    expect(key).toBe(`patients/${G3}/reports/${queued.id}.jpg`);

    // AI units recorded, ids and numbers only.
    const usage = await t.db
      .selectFrom('usage_events')
      .select(['units', 'unit_type', 'meta'])
      .where('event_type', '=', 'ai.lab_extract')
      .execute();
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ unit_type: 'tokens' });
    expect(JSON.stringify(usage[0]?.meta)).not.toMatch(/SGPT|Tapi/);

    // Unconfirmed values never reach the patient summary.
    const p = (await http().get(`/patients/${G3}`).set('Authorization', `Bearer ${saiyam}`).expect(200))
      .body as PatientDetail;
    expect(JSON.stringify(p)).not.toContain('"64"');
  });

  it('puts several photos into one PDF and serves the file', async () => {
    const res = await upload(G3, saiyam, { kind: 'lab_report' }, [
      { buf: JPG, name: 'p1.jpg' },
      { buf: JPG, name: 'p2.jpg' },
    ]).expect(201);
    const r = res.body as PatientReport;
    expect(r.pages).toBe(2);
    const file = await http()
      .get(`/reports/${r.id}/file`)
      .set('Authorization', `Bearer ${samradnyee}`)
      .buffer(true)
      .parse((resp, cb) => {
        const chunks: Buffer[] = [];
        resp.on('data', (c: Buffer) => chunks.push(c));
        resp.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['content-disposition']).toBe(`inline; filename="report-${r.id}.pdf"`);
    expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    await t.jobs.idle();
  });

  it("summarises a narrative report linked to the doctor's visit", async () => {
    const visitId = 'b1b2c3d4-0000-4000-8000-000000000065';
    await http()
      .put(`/visits/${visitId}`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ patientId: G3, fields: [] })
      .expect(200);
    const res = await upload(G3, saiyam, { kind: 'narrative_report', visitId }, [
      { buf: PDF, name: 'usg.pdf' },
    ]).expect(201);
    await t.jobs.idle();
    const r = await get((res.body as PatientReport).id);
    expect(r).toMatchObject({
      visitId,
      kind: 'narrative_report',
      status: 'ready',
      reportType: 'USG abdomen',
      reportDate: '2026-11-20',
      summary: expect.stringContaining('fatty liver'),
      lab: null,
    });
  });

  it('returns the first upload when the phone retries with the same id', async () => {
    const clientUploadId = 'c1b2c3d4-0000-4000-8000-000000000001';
    const a = await upload(G3, saiyam, { kind: 'lab_report', clientUploadId }, [
      { buf: JPG, name: 'r.jpg' },
    ]).expect(201);
    const b = await upload(G3, saiyam, { kind: 'lab_report', clientUploadId }, [
      { buf: JPG, name: 'r.jpg' },
    ]).expect(201);
    expect((b.body as PatientReport).id).toBe((a.body as PatientReport).id);
    const rows = await t.db
      .selectFrom('attachments')
      .select('id')
      .where('client_upload_id', '=', clientUploadId)
      .execute();
    expect(rows).toHaveLength(1);
    await t.jobs.idle();
  });

  it("lists the patient's reports, newest first, for both doctors", async () => {
    const mine = await http()
      .get(`/patients/${G3}/reports`)
      .set('Authorization', `Bearer ${saiyam}`)
      .expect(200);
    const theirs = await http()
      .get(`/patients/${G3}/reports`)
      .set('Authorization', `Bearer ${samradnyee}`)
      .expect(200);
    const list = mine.body as PatientReport[];
    expect(list.length).toBeGreaterThanOrEqual(4);
    expect(theirs.body).toEqual(list);
    const times = list.map((r) => r.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
  });

  it('refuses uploads it cannot or must not take', async () => {
    const jpg = [{ buf: JPG, name: 'r.jpg' }];
    // DIG-96: the other doctor's patient is view-only.
    expect((await upload(E2, saiyam, { kind: 'lab_report' }, jpg).expect(403)).body.code).toBe(
      'not_your_patient',
    );
    expect((await upload(G3, saiyam, { kind: 'xray' }, jpg).expect(400)).body.code).toBe('invalid_kind');
    expect((await upload(G3, saiyam, { kind: 'lab_report' }, []).expect(400)).body.code).toBe('no_file');
    expect(
      (
        await upload(G3, saiyam, { kind: 'lab_report' }, [
          { buf: Buffer.from('hello'), name: 'r.jpg' },
        ]).expect(400)
      ).body.code,
    ).toBe('unsupported_file');
    expect(
      (
        await upload(G3, saiyam, { kind: 'lab_report' }, [
          { buf: PDF, name: 'a.pdf' },
          { buf: JPG, name: 'b.jpg' },
        ]).expect(400)
      ).body.code,
    ).toBe('pdf_with_others');
    expect(
      (
        await upload(
          G3,
          saiyam,
          { kind: 'lab_report', visitId: 'd1b2c3d4-0000-4000-8000-000000000001' },
          jpg,
        ).expect(404)
      ).body.code,
    ).toBe('not_found');
    const big = Buffer.concat([JPG, Buffer.alloc(6 * 1024 * 1024)]);
    expect(
      (
        await upload(G3, saiyam, { kind: 'lab_report' }, [
          { buf: big, name: 'a.jpg' },
          { buf: big, name: 'b.jpg' },
        ]).expect(413)
      ).body.code,
    ).toBe('too_large');
    await upload(G3, admin, { kind: 'lab_report' }, jpg).expect(403);
    await http()
      .get(`/reports/${seedUuid('nothing')}`)
      .set('Authorization', `Bearer ${saiyam}`)
      .expect(404);
  });

  it('clears uploaded reports with "Clear test visits"', async () => {
    await http().post('/admin/test-visits/clear').set('Authorization', `Bearer ${admin}`).expect(200);
    const left = await t.db
      .selectFrom('attachments')
      .select('id')
      .where('kind', 'in', ['lab_report', 'narrative_report'])
      .execute();
    expect(left).toEqual([]);
  });
});

describe('reports without a reader (local runs)', () => {
  let t: TestApp;
  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('keeps the file and marks the report failed with a reason', async () => {
    t = await startApp();
    const tok = await t.tokenFor('saiyam');
    const res = await request(t.app.getHttpServer())
      .post(`/patients/${seedUuid('patient:G3')}/reports`)
      .set('Authorization', `Bearer ${tok}`)
      .field('kind', 'lab_report')
      .attach('files', JPG, 'r.jpg')
      .expect(201);
    await t.jobs.idle();
    const r = (
      await request(t.app.getHttpServer())
        .get(`/reports/${(res.body as PatientReport).id}`)
        .set('Authorization', `Bearer ${tok}`)
        .expect(200)
    ).body as PatientReport;
    expect(r).toMatchObject({ status: 'failed', errorCode: 'not_configured', lab: null });
    await request(t.app.getHttpServer())
      .get(`/reports/${r.id}/file`)
      .set('Authorization', `Bearer ${tok}`)
      .expect(200);
  });
});

describe('confirming lab values (DIG-67)', () => {
  let t: TestApp;
  let saiyam: string;
  let samradnyee: string;
  const http = () => request(t.app.getHttpServer());
  const G3 = seedUuid('patient:G3');
  const auth = (tok: string) => ({ Authorization: `Bearer ${tok}` });

  async function readReport(visitId?: string): Promise<PatientReport> {
    let req = http().post(`/patients/${G3}/reports`).set(auth(saiyam)).field('kind', 'lab_report');
    if (visitId) req = req.field('visitId', visitId);
    const res = await req.attach('files', JPG, 'r.jpg').expect(201);
    await t.jobs.idle();
    return (
      await http()
        .get(`/reports/${(res.body as PatientReport).id}`)
        .set(auth(saiyam))
        .expect(200)
    ).body as PatientReport;
  }
  const lines = (r: PatientReport) =>
    (r.lab?.values ?? []).map((v) => ({
      id: v.id,
      code: v.code,
      printedName: v.printedName,
      value: v.value,
      unit: v.unit,
      refRange: v.refRange,
      flag: v.flag,
      rejected: false,
    }));

  beforeAll(async () => {
    t = await startApp(0, { labReader: fakeReader });
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('gives earlier confirmed results for the sparklines', async () => {
    const r = await readReport();
    const h = (await http().get(`/reports/${r.id}/history`).set(auth(saiyam)).expect(200))
      .body as LabHistory[];
    // Imran's seed ALT values (112, then 94); GGT has no earlier result.
    expect(h).toEqual([
      {
        code: 'ALT',
        points: [
          { date: '2026-07-08', value: 112, text: '112', flag: 'H' },
          { date: '2026-09-16', value: 94, text: '94', flag: 'H' },
        ],
      },
    ]);
  });

  it('confirms with an edit and an added line; the values then reach the summary, trends and visit record', async () => {
    const visitId = 'b1b2c3d4-0000-4000-8000-000000000067';
    await http().put(`/visits/${visitId}`).set(auth(saiyam)).send({ patientId: G3, fields: [] }).expect(200);
    const r = await readReport(visitId);

    // Before confirming, nothing read is in the visit record.
    const before = (await http().get(`/visits/${visitId}`).set(auth(saiyam)).expect(200)).body as VisitDetail;
    expect(before.labReports).toEqual([]);

    const [alt, ggt] = lines(r);
    const res = await http()
      .put(`/reports/${r.id}/lab`)
      .set(auth(saiyam))
      .send({
        reportDate: '2026-11-26',
        labName: 'Tapi Pathology Lab',
        values: [
          alt,
          { ...ggt, value: '59' },
          {
            id: null,
            code: 'TBIL',
            printedName: 'S. Bilirubin Total',
            value: '0.8',
            unit: 'mg/dL',
            refRange: '0.2–1.2',
            flag: null,
            rejected: false,
          },
        ],
      })
      .expect(200);
    const done = res.body as PatientReport;
    expect(done.lab).toMatchObject({ confirmed: true, confirmedAt: expect.any(String) });
    expect(done.lab?.values.map((v) => [v.code, v.value, v.edited, v.abnormal])).toEqual([
      ['ALT', '64', false, true],
      ['GGT', '59', true, true],
      ['TBIL', '0.8', true, false],
    ]);

    const p = (await http().get(`/patients/${G3}`).set(auth(saiyam)).expect(200)).body as PatientDetail;
    expect(p.latestLabs.find((l) => l.testCode === 'ALT')).toMatchObject({
      value: '64',
      reportDate: '2026-11-26',
    });
    const trend = (await http().get(`/patients/${G3}/trends/ALT`).set(auth(saiyam)).expect(200))
      .body as Trend;
    expect(trend.points.map((pt) => pt.text)).toEqual(['112', '94', '64']);
    const after = (await http().get(`/visits/${visitId}`).set(auth(saiyam)).expect(200)).body as VisitDetail;
    expect(after.labReports[0]?.values.map((v) => v.testCode)).toEqual(['ALT', 'GGT', 'TBIL']);

    const usage = await t.db
      .selectFrom('usage_events')
      .select('meta')
      .where('event_type', '=', 'lab.confirmed')
      .executeTakeFirstOrThrow();
    expect(usage.meta).toMatchObject({
      reportId: r.id,
      again: false,
      kept: 3,
      edited: 1,
      rejected: 0,
      added: 1,
    });

    // Confirming again corrects the record: GGT rejected.
    const again = await http()
      .put(`/reports/${r.id}/lab`)
      .set(auth(saiyam))
      .send({
        reportDate: '2026-11-26',
        labName: 'Tapi Pathology Lab',
        values: (done.lab?.values ?? []).map((v) => ({
          id: v.id,
          code: v.code,
          printedName: v.printedName,
          value: v.value,
          unit: v.unit,
          refRange: v.refRange,
          flag: v.flag,
          rejected: v.code === 'GGT',
        })),
      })
      .expect(200);
    expect((again.body as PatientReport).lab?.values.map((v) => v.code)).toEqual(['ALT', 'TBIL']);
  });

  it('refuses confirmations it cannot take', async () => {
    const r = await readReport();
    const [alt, ggt] = lines(r);
    const put = (tok: string, b: object) => http().put(`/reports/${r.id}/lab`).set(auth(tok)).send(b);
    const ok = { reportDate: '2026-11-26', labName: null, values: [alt, ggt] };
    expect((await put(saiyam, { ...ok, values: [alt] }).expect(400)).body.code).toBe('values_mismatch');
    expect(
      (await put(saiyam, { ...ok, values: [alt, { ...ggt, code: 'NOPE' }] }).expect(400)).body.code,
    ).toBe('invalid_input');
    expect((await put(samradnyee, ok).expect(403)).body.code).toBe('not_your_patient');
    await http()
      .put(`/reports/${seedUuid('nothing')}/lab`)
      .set(auth(saiyam))
      .send(ok)
      .expect(404);
  });
});
