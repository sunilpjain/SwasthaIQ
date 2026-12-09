import request from 'supertest';
import type { AdminTable, AdminViewData, CostRate } from '@swasthyaiq/shared';
import { startApp, type TestApp } from './helpers';
import { seedUuid } from '../src/seed/seed';

// DIG-77: same-day cost per consult, priced from recorded units with the editable rate table.
describe('admin cost view and rate table (DIG-77)', () => {
  let t: TestApp;
  let admin: string;
  let saiyam: string;
  const http = () => request(t.app.getHttpServer());
  const DAY = '2026-01-15';
  const AT = new Date(`${DAY}T06:00:00Z`);
  const SAIYAM = seedUuid('user:saiyam');
  const REVIEW = seedUuid('user:playreview');
  const G1 = seedUuid('patient:G1');
  const OPUS = 'in.anthropic.claude-opus-5';

  const view = async (q: Record<string, string> = {}): Promise<AdminViewData> =>
    (
      await http()
        .get('/admin/views/cost')
        .query({ from: DAY, to: DAY, ...q })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200)
    ).body as AdminViewData;
  const table = (v: AdminViewData, id: string): AdminTable => v.tables.find((x) => x.id === id)!;
  const tile = (v: AdminViewData, label: string) => v.tiles.find((x) => x.label === label)?.value;
  const row = (v: AdminViewData, item: string, engine: string) =>
    table(v, 'items').rows.find((r) => r.item === item && r.engine === engine);

  const event = (
    userId: string,
    type: string,
    units: number,
    meta: Record<string, unknown> = {},
    o: { unitType?: string; cost?: number } = {},
  ) =>
    t.db
      .insertInto('usage_events')
      .values({
        user_id: userId,
        event_type: type,
        units: String(units),
        unit_type: o.unitType ?? null,
        cost_inr: o.cost === undefined ? null : String(o.cost),
        meta: JSON.stringify(meta),
        at: AT,
      })
      .execute();

  beforeAll(async () => {
    t = await startApp();
    admin = await t.tokenFor('admin');
    saiyam = await t.tokenFor('saiyam');
    // 10 audio minutes: 10 × ₹0.49 = ₹4.90
    await event(SAIYAM, 'stt.sarvam', 600, { dictationId: 'd1' }, { unitType: 'audio_seconds' });
    // 2 Textract pages: 2 × $0.015 × 85 = ₹2.55
    await event(SAIYAM, 'ocr.textract', 2, { scanId: 's1', model: 'textract' }, { unitType: 'pages' });
    // Dictation → note: (10,000 × $5 + 2,000 × $25) / 1M × 85 = ₹8.50
    await event(
      SAIYAM,
      'llm.structure',
      12000,
      { dictationId: 'd1', model: OPUS, inputTokens: 10000, outputTokens: 2000 },
      { unitType: 'tokens', cost: 99 },
    );
    // Scan → note: (4,000 × $5 + 1,200 × $25) / 1M × 85 = ₹4.25
    await event(
      SAIYAM,
      'llm.structure',
      5200,
      { scanId: 's1', model: OPUS, inputTokens: 4000, outputTokens: 1200 },
      { unitType: 'tokens' },
    );
    // A vision read from before DIG-77 (token total only): its stored ₹1.20
    await event(
      SAIYAM,
      'ai.scan_read',
      5000,
      { scanId: 's1', model: OPUS },
      { unitType: 'tokens', cost: 1.2 },
    );
    // No rate for Transcribe yet; and the review account is left out of "all doctors".
    await event(SAIYAM, 'stt.transcribe', 60, {}, { unitType: 'audio_seconds' });
    await event(REVIEW, 'stt.sarvam', 6000, {}, { unitType: 'audio_seconds' });
    for (let i = 0; i < 2; i++) {
      await t.db
        .insertInto('visits')
        .values({
          patient_id: G1,
          doctor_id: SAIYAM,
          visit_date: DAY,
          status: 'signed',
          signed_at: AT,
          created_at: AT,
          updated_at: AT,
        })
        .execute();
    }
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('prices each item from its units with the rate table', async () => {
    const v = await view();
    expect(row(v, 'Speech to text', 'Sarvam')).toMatchObject({ calls: 1, quantity: 10, rupees: 4.9 });
    expect(row(v, 'Page reading', 'Textract')).toMatchObject({ quantity: 2, unit: 'pages', rupees: 2.55 });
    expect(row(v, 'Dictation → note', 'Claude Opus 5')).toMatchObject({ quantity: 12000, rupees: 8.5 });
    expect(row(v, 'Scanned page → note', 'Claude Opus 5')).toMatchObject({ rupees: 4.25 });
    expect(row(v, 'Page reading', 'Claude vision (Claude Opus 5)')).toMatchObject({ rupees: 1.2 });
    expect(row(v, 'Speech to text', 'Amazon Transcribe')).toMatchObject({ rupees: null });
    expect(tile(v, 'AI spend')).toBe(21.4);
    expect(tile(v, 'Signed consults')).toBe(2);
    expect(tile(v, 'AI per consult')).toBe(10.7);
    // ₹3,200 a month × 12 / 365 for one day
    expect(tile(v, 'Fixed AWS share')).toBe(105.21);
    expect(tile(v, 'All-in per consult')).toBeCloseTo(63.3, 1);
    expect(row(v, 'Fixed AWS', 'Server, database, storage, network')).toMatchObject({ quantity: 1 });
    expect(table(v, 'days').rows).toEqual([
      { day: DAY, ai: 21.4, fixed: 105.21, consults: 2, aiPerConsult: 10.7 },
    ]);
    expect(v.notes.join(' ')).toMatch(/No rate yet for: Speech to text: Amazon Transcribe/);
    expect(v.notes.join(' ')).toMatch(/Cost Explorer/);
  });

  it('leaves the fixed AWS cost out for one doctor', async () => {
    const v = await view({ doctor: 'saiyam' });
    expect(tile(v, 'Fixed AWS share')).toBeNull();
    expect(tile(v, 'All-in per consult')).toBe(10.7);
    expect(row(v, 'Fixed AWS', 'Server, database, storage, network')).toBeUndefined();
    const review = await view({ doctor: 'playreview' });
    expect(tile(review, 'AI spend')).toBe(49);
  });

  it('lets the admin edit rates, re-pricing the view, and audits it', async () => {
    const before = (await http().get('/admin/cost-rates').set('Authorization', `Bearer ${admin}`).expect(200))
      .body as CostRate[];
    expect(before.map((r) => r.id)).toEqual([
      'usd_inr',
      'sarvam_stt',
      'textract_page',
      'opus5_input',
      'opus5_output',
      'aws_fixed_month',
    ]);
    expect(before.find((r) => r.id === 'sarvam_stt')).toMatchObject({
      price: 0.49,
      currency: 'INR',
      updatedBy: null,
    });

    const after = (
      await http()
        .put('/admin/cost-rates')
        .set('Authorization', `Bearer ${admin}`)
        .send({ rates: [{ id: 'sarvam_stt', price: 0.98 }] })
        .expect(200)
    ).body as CostRate[];
    expect(after.find((r) => r.id === 'sarvam_stt')).toMatchObject({ price: 0.98, updatedBy: 'admin' });
    expect(row(await view(), 'Speech to text', 'Sarvam')).toMatchObject({ rupees: 9.8 });

    const audit = await t.db
      .selectFrom('audit_log')
      .select(['action', 'status_code'])
      .where('action', '=', 'settings.cost_rates')
      .execute();
    expect(audit).toEqual([{ action: 'settings.cost_rates', status_code: 200 }]);
  });

  it('refuses bad rates and non-admins', async () => {
    const put = (body: unknown, token = admin) =>
      http()
        .put('/admin/cost-rates')
        .set('Authorization', `Bearer ${token}`)
        .send(body as object);
    await put({ rates: [{ id: 'gpu', price: 1 }] }).expect(400);
    await put({ rates: [{ id: 'sarvam_stt', price: -1 }] }).expect(400);
    await put({ rates: [{ id: 'usd_inr', price: 0 }] }).expect(400);
    await put({
      rates: [
        { id: 'sarvam_stt', price: 1 },
        { id: 'sarvam_stt', price: 2 },
      ],
    }).expect(400);
    await put({ rates: [] }).expect(400);
    await put({ rates: [{ id: 'sarvam_stt', price: 1 }] }, saiyam).expect(403);
    await http().get('/admin/cost-rates').set('Authorization', `Bearer ${saiyam}`).expect(403);
  });
});
