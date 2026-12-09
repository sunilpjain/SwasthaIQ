import request from 'supertest';
import type { AdminTable, AdminViewData } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { istMidnight } from '../src/clinic/queue-schedule';
import { seedUuid } from '../src/seed/seed';
import { weekOf } from '../src/admin/admin-views.service';

// DIG-75: the admin dashboard views. Synthetic seed patients only.
describe('admin dashboard views (DIG-75)', () => {
  let t: TestApp;
  let admin: string;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const today = new Date(istMidnight(new Date()).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const SAIYAM = seedUuid('user:saiyam');
  const REVIEW = seedUuid('user:playreview');
  const G1 = seedUuid('patient:G1');
  const G2 = seedUuid('patient:G2');
  const R1 = seedUuid('patient:R1');
  const NOW = new Date();

  const view = async (name: string, q: Record<string, string> = {}): Promise<AdminViewData> =>
    (
      await http()
        .get(`/admin/views/${name}`)
        .query({ from: today, to: today, ...q })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200)
    ).body as AdminViewData;
  const table = (v: AdminViewData, id: string): AdminTable => v.tables.find((x) => x.id === id)!;
  const tile = (v: AdminViewData, label: string) => v.tiles.find((x) => x.label === label)?.value;

  async function visit(doctor: string, patient: string, o: { signed?: boolean } = {}): Promise<string> {
    const v = await t.db
      .insertInto('visits')
      .values({ patient_id: patient, doctor_id: doctor, visit_date: today, created_at: NOW, updated_at: NOW })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (o.signed) await sign(v.id);
    return v.id;
  }
  const sign = (id: string) =>
    t.db.updateTable('visits').set({ status: 'signed', signed_at: NOW }).where('id', '=', id).execute();
  const field = (visitId: string, key: string, source: 'typed' | 'dictated' | 'scanned', value = 'x') =>
    t.db
      .insertInto('consult_fields')
      .values({
        visit_id: visitId,
        section: 'history',
        key,
        value,
        source,
        confidence: null,
        updated_at: NOW,
      })
      .execute();
  async function attachment(o: { kind: 'scan' | 'lab_report'; status?: 'ready' | 'failed'; error?: string }) {
    return (
      await t.db
        .insertInto('attachments')
        .values({
          patient_id: G1,
          kind: o.kind,
          s3_key: `test/${Math.random()}`,
          mime_type: 'image/jpeg',
          bytes: 10,
          created_by: SAIYAM,
          created_at: NOW,
          status: o.status ?? 'ready',
          error_code: o.error ?? null,
        })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;
  }

  beforeAll(async () => {
    t = await startApp();
    admin = await t.tokenFor('admin');
    saiyam = await t.tokenFor('saiyam');

    // Activity: two consults for Dr Saiyam today (one signed, 10 minutes), one for the review account.
    const a = await visit(SAIYAM, G1);
    await field(a, 'complaint', 'typed');
    await field(a, 'history', 'dictated');
    const b = await visit(SAIYAM, G2);
    await field(b, 'complaint', 'typed');
    const p = await t.db
      .insertInto('prescriptions')
      .values({ visit_id: b, created_at: NOW })
      .returning('id')
      .executeTakeFirstOrThrow();
    const rxLine = (position: number, medicineId: string | null) => ({
      prescription_id: p.id,
      position,
      medicine_brand: 'Brand',
      medicine_id: medicineId,
      medicine_generic: 'generic',
      form: 'tab',
      dose: '1',
      frequency: 'OD',
      duration: '5 days',
    });
    const [line] = await t.db
      .insertInto('rx_lines')
      .values([rxLine(1, 'med-1'), rxLine(2, null)])
      .returning('id')
      .execute();
    await t.db
      .insertInto('rx_overrides')
      .values({
        visit_id: b,
        rx_line_id: line!.id,
        kind: 'allergy',
        rule: 'allergy:penicillin',
        overridden_by: SAIYAM,
      })
      .execute();
    await sign(b);
    await t.db
      .insertInto('usage_events')
      .values([
        {
          user_id: SAIYAM,
          event_type: 'visit.signed',
          meta: JSON.stringify({ visitId: b, consultSeconds: 600, draftSeconds: 900 }),
          cost_inr: null,
          at: NOW,
        },
        {
          user_id: SAIYAM,
          event_type: 'app.error',
          meta: JSON.stringify({ code: 'SIGN-NET', screen: 'consult' }),
          cost_inr: null,
          at: NOW,
        },
        {
          user_id: SAIYAM,
          event_type: 'stt.sarvam',
          meta: JSON.stringify({ seconds: 120, firstWordMs: 800 }),
          cost_inr: null,
          at: NOW,
        },
      ])
      .execute();
    await visit(REVIEW, R1, { signed: true });

    // Dictation in Hindi: 2 values accepted, 1 edited, 1 rejected.
    const d = await t.db
      .insertInto('dictations')
      .values({
        visit_id: a,
        doctor_id: SAIYAM,
        engine: 'sarvam',
        status: 'stopped',
        audio_seconds: 120,
        created_at: NOW,
        structure_status: 'done',
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('dictation_segments')
      .values([
        { dictation_id: d.id, seq: 1, text: 'synthetic words', language: 'hi-IN', created_at: NOW },
        { dictation_id: d.id, seq: 2, text: 'synthetic words', language: 'hi-IN', created_at: NOW },
        { dictation_id: d.id, seq: 3, text: 'synthetic words', language: 'en-IN', created_at: NOW },
      ])
      .execute();
    const statuses = ['accepted', 'accepted', 'edited', 'rejected'] as const;
    for (const [i, status] of statuses.entries()) {
      const fp = await t.db
        .insertInto('field_proposals')
        .values({
          visit_id: a,
          batch_id: d.id,
          position: i,
          source: 'dictated',
          section: 'history',
          key: `k${i}`,
          value: 'v',
          confidence: 0.9,
          created_at: NOW,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await t.db.updateTable('field_proposals').set({ status }).where('id', '=', fp.id).execute();
    }

    // A scanned page read by both engines; vision picked.
    const scan = await attachment({ kind: 'scan' });
    const lines = (cs: number[]) =>
      JSON.stringify(cs.map((confidence, i) => ({ page: 1, text: `line ${i}`, confidence })));
    await t.db
      .insertInto('scan_reads')
      .values([
        {
          attachment_id: scan,
          engine: 'textract',
          status: 'ok',
          lines: lines([0.95, 0.85, 0.5]),
          mean_confidence: '0.77',
          chosen: false,
          ms: 2000,
          created_at: NOW,
        },
        {
          attachment_id: scan,
          engine: 'vision',
          status: 'ok',
          lines: lines([0.95, 0.95, 0.7]),
          mean_confidence: '0.87',
          chosen: true,
          ms: 6000,
          created_at: NOW,
        },
      ])
      .execute();
    await attachment({ kind: 'scan', status: 'failed', error: 'too_dark' });

    // A lab report with one corrected value.
    const lab = await t.db
      .insertInto('lab_reports')
      .values({ patient_id: G1, visit_id: a, report_date: today, confirmed: true, created_at: NOW })
      .returning('id')
      .executeTakeFirstOrThrow();
    await t.db
      .insertInto('lab_values')
      .values([
        {
          lab_report_id: lab.id,
          test_code: 'ALT',
          test_name: 'ALT',
          value_text: '80',
          value_num: '80',
          confidence: '0.9',
          abnormal: true,
          edited: true,
        },
        {
          lab_report_id: lab.id,
          test_code: 'AST',
          test_name: 'AST',
          value_text: '30',
          value_num: '30',
          confidence: '0.9',
        },
      ])
      .execute();
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('is for the admin only and checks its query', async () => {
    await http()
      .get('/admin/views/activity')
      .query({ from: today, to: today })
      .set('Authorization', `Bearer ${saiyam}`)
      .expect(403);
    const bad = async (path: string, q: Record<string, string>) =>
      (await http().get(path).query(q).set('Authorization', `Bearer ${admin}`).expect(400)).body.code;
    expect(await bad('/admin/views/nope', { from: today, to: today })).toBe('invalid_query');
    expect(await bad('/admin/views/activity', { from: '2026-02-30', to: today })).toBe('invalid_query');
    expect(await bad('/admin/views/activity', { from: today, to: '2020-01-01' })).toBe('invalid_query');
    expect(await bad('/admin/views/activity', { from: '2020-01-01', to: today })).toBe('invalid_query');
    expect(await bad('/admin/views/activity', { from: today, to: today, doctor: 'admin' })).toBe(
      'invalid_query',
    );
    expect(await bad('/admin/views/audit', { from: today, to: today, patient: "G1'--" })).toBe(
      'invalid_query',
    );
  });

  it('records each sign-in once, from the token’s auth_time', async () => {
    const authTime = Math.floor(Date.now() / 1000) - 60;
    for (const iat of [authTime, authTime + 30]) {
      const tok = await t.tokenFor('samradnyee', { iat, authTime });
      await http().get('/me').set('Authorization', `Bearer ${tok}`).expect(200);
    }
    const again = await t.tokenFor('samradnyee', { authTime: authTime + 5 });
    await http().get('/me').set('Authorization', `Bearer ${again}`).expect(200);
    await new Promise((r) => setTimeout(r, 100)); // recorded in the background
    const rows = await t.db
      .selectFrom('user_sign_ins')
      .select(['client'])
      .where('user_id', '=', seedUuid('user:samradnyee'))
      .execute();
    expect(rows).toEqual([{ client: 'android' }, { client: 'android' }]);
  });

  it('activity: consults and times per doctor, the review account left out unless picked', async () => {
    const v = await view('activity');
    expect(tile(v, 'Consults started')).toBe(2);
    expect(tile(v, 'Consults signed')).toBe(1);
    expect(tile(v, 'Avg minutes per consult')).toBe(10);
    const saiyamRow = table(v, 'doctors').rows.find((r) => r.username === 'saiyam')!;
    expect(saiyamRow).toMatchObject({ started: 2, signed: 1, minutes: 10 });
    expect(saiyamRow.lastActive).not.toBeNull();
    expect(table(v, 'doctors').rows.map((r) => r.username)).not.toContain('playreview');
    expect(table(v, 'by-day').rows[0]).toMatchObject({ day: today, started: 2 });
    expect(table(v, 'by-week').rows[0]).toMatchObject({ week: weekOf(today) });

    const review = await view('activity', { doctor: 'playreview' });
    expect(tile(review, 'Consults signed')).toBe(1);
    expect(review.doctor).toBe('playreview');
  });

  it('capture modes: per consult, decisions by language, OCR confidence bands', async () => {
    const v = await view('capture');
    const modes = Object.fromEntries(table(v, 'modes').rows.map((r) => [r.mode, r.consults]));
    // Consult A: typed and dictated fields (Mixed). Consult B: typed field and typed Rx lines (Type).
    expect(modes).toMatchObject({ Mixed: 1, Type: 1, Dictate: 0, Scan: 0 });
    expect(tile(v, 'Used dictation or scan')).toBe(50);
    const hindi = table(v, 'decisions').rows.find((r) => r.language === 'Hindi')!;
    expect(hindi).toMatchObject({ accepted: 2, edited: 1, rejected: 1, acceptedShare: 50 });
    const bands = Object.fromEntries(table(v, 'ocr-confidence').rows.map((r) => [r.engine, r]));
    expect(bands.Textract).toMatchObject({ b90: 1, b80: 1, b60: 0, low: 1, lines: 3 });
    expect(bands['Shown to the doctor']).toMatchObject({ b90: 2, b60: 1, lines: 3 });
  });

  it('labs and prescriptions: corrections, list vs typed lines, overrides', async () => {
    const v = await view('labs-rx');
    expect(table(v, 'labs').rows[0]).toMatchObject({
      reports: 1,
      confirmed: 1,
      values: 2,
      corrected: 1,
      correctedShare: 50,
      abnormal: 1,
    });
    expect(table(v, 'rx').rows[0]).toMatchObject({
      signed: 1,
      withRx: 1,
      lines: 2,
      fromList: 1,
      freeText: 1,
    });
    expect(table(v, 'overrides').rows).toEqual([
      { doctor: 'Dr. Saiyam Shah', kind: 'Allergy', rule: 'allergy:penicillin', count: 1 },
    ]);
    expect(tile(v, 'Warnings overridden')).toBe(1);
  });

  it('engines: Sarvam dictation and both page readers', async () => {
    const v = await view('engines');
    expect(table(v, 'speech').rows[0]).toMatchObject({
      engine: 'Sarvam',
      dictations: 1,
      minutes: 2,
      firstWordMs: 800,
      structured: 100,
      acceptedShare: 50,
    });
    const ocr = Object.fromEntries(table(v, 'ocr').rows.map((r) => [r.engine, r]));
    expect(ocr.Textract).toMatchObject({ reads: 1, chosen: 0, seconds: 2, confidence: 0.77 });
    expect(ocr['Claude vision']).toMatchObject({ reads: 1, chosen: 1, seconds: 6 });
    expect(tile(v, 'Claude vision picked')).toBe(100);
    expect(v.notes.join(' ')).toMatch(/DIG-58/);
  });

  it('errors: app codes and server-side failures', async () => {
    const v = await view('errors');
    expect(table(v, 'app-errors').rows).toEqual([
      { day: today, doctor: 'Dr. Saiyam Shah', code: 'SIGN-NET', screen: 'consult', count: 1 },
    ]);
    expect(table(v, 'server-failures').rows).toContainEqual({
      area: 'Upload (scan)',
      code: 'too_dark',
      count: 1,
    });
  });

  it('audit log: by doctor and by patient token', async () => {
    await http()
      .post(`/patients/${G1}/allergies`)
      .set('Authorization', `Bearer ${saiyam}`)
      .send({ name: 'Sulfa' })
      .expect(201);
    const forG1 = await view('audit', { patient: 'g1' });
    expect(forG1.patient).toBe('G1');
    expect(table(forG1, 'audit').rows.map((r) => r.action)).toContain('allergy.add');
    const forG2 = await view('audit', { patient: 'G2' });
    expect(table(forG2, 'audit').rows.map((r) => r.action)).not.toContain('allergy.add');
    const byDoctor = await view('audit', { doctor: 'samradnyee' });
    expect(table(byDoctor, 'audit').rows.every((r) => r.user === 'samradnyee')).toBe(true);
    const unknown = await view('audit', { patient: 'Z99' });
    expect(unknown.notes[0]).toMatch(/No patient has the token Z99/);
  });

  it('never sends patient names or note text', async () => {
    const names = await t.db.selectFrom('patients').select('full_name').execute();
    for (const name of ['activity', 'capture', 'labs-rx', 'engines', 'cost', 'errors', 'audit']) {
      const body = JSON.stringify(await view(name));
      for (const { full_name } of names) expect(body).not.toContain(full_name);
      expect(body).not.toContain('synthetic words');
    }
  });
});
