import request from 'supertest';
import type { AdminViewData, FeedbackResult } from '@swasthyaiq/shared';
import { FEEDBACK_VOICE_MAX_BYTES } from '@swasthyaiq/shared';
import type { SpeechCallbacks, SpeechEngine, SpeechSession } from '../src/dictation/speech-engine';
import { logger } from '../src/logging/logger';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/** Says one sentence back for any audio; can be told to fail or hear nothing. */
class FakeEngine implements SpeechEngine {
  readonly name = 'sarvam';
  available = true;
  mode: 'ok' | 'silent' | 'fail' = 'ok';
  frames = 0;
  open(cb: SpeechCallbacks): Promise<SpeechSession> {
    if (this.mode === 'fail') return Promise.reject(new Error('connect_failed'));
    return Promise.resolve({
      send: () => {
        this.frames += 1;
      },
      finish: async () => {
        if (this.mode === 'ok') cb.final('The print button did nothing', 'en-IN');
      },
      abort: () => undefined,
    });
  }
}

// DIG-78: the feedback button. Synthetic text only.
describe('feedback button (DIG-78)', () => {
  let t: TestApp;
  let saiyam: string;
  let admin: string;
  const engine = new FakeEngine();
  const http = () => request(t.app.getHttpServer());
  const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const pcm = (seconds: number) => Buffer.alloc(seconds * 32000);
  const send = (fields: Record<string, string>, voice?: Buffer, token = saiyam) => {
    let r = http().post('/feedback').set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    if (voice)
      r = r.attach('voice', voice, { filename: 'voice.pcm', contentType: 'application/octet-stream' });
    return r;
  };
  const base = { screen: '/consult', appVersion: '1.0.0 (6) · a1b2c3d4' };

  beforeAll(async () => {
    t = await startApp(0, { speech: engine });
    saiyam = await t.tokenFor('saiyam');
    admin = await t.tokenFor('admin');
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('saves a typed note with the screen and app version, audited, never logged', async () => {
    const info = jest.spyOn(logger, 'info');
    const res = await send({ ...base, note: 'Rx preview cut off the last line' }).expect(201);
    expect(res.body).toMatchObject({ voiceStatus: 'none', transcript: null });
    const row = await t.db
      .selectFrom('app_feedback')
      .selectAll()
      .where('id', '=', (res.body as FeedbackResult).id)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      screen: '/consult',
      app_version: base.appVersion,
      note: 'Rx preview cut off the last line',
    });
    const audit = await t.db
      .selectFrom('audit_log')
      .select(['action', 'status_code'])
      .where('action', '=', 'feedback.add')
      .execute();
    expect(audit).toEqual([{ action: 'feedback.add', status_code: 201 }]);
    expect(JSON.stringify(info.mock.calls)).not.toContain('Rx preview cut off');
    info.mockRestore();
  });

  it('turns a voice note into text, keeps no audio, and counts the minutes', async () => {
    const res = await send({ ...base, screen: '/summary' }, pcm(3)).expect(201);
    expect(res.body).toMatchObject({ voiceStatus: 'done', transcript: 'The print button did nothing' });
    expect(engine.frames).toBe(6); // 3 s in 0.5 s frames
    const row = await t.db
      .selectFrom('app_feedback')
      .select(['note', 'voice_seconds', 'transcript'])
      .where('id', '=', (res.body as FeedbackResult).id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ note: null, voice_seconds: '3.0', transcript: 'The print button did nothing' });
    const usage = await t.db
      .selectFrom('usage_events')
      .select(['event_type', 'units', 'unit_type'])
      .where('event_type', '=', 'stt.sarvam')
      .execute();
    expect(usage).toEqual([{ event_type: 'stt.sarvam', units: '3', unit_type: 'audio_seconds' }]);
    expect(await t.db.selectFrom('attachments').select('id').where('kind', '=', 'audio').execute()).toEqual(
      [],
    );
  });

  it('still saves when the voice note cannot be heard or turned into text', async () => {
    engine.mode = 'silent';
    expect((await send({ ...base, note: 'typed too' }, pcm(1)).expect(201)).body).toMatchObject({
      voiceStatus: 'empty',
    });
    engine.mode = 'fail';
    expect((await send(base, pcm(1)).expect(201)).body).toMatchObject({
      voiceStatus: 'failed',
      transcript: null,
    });
    engine.mode = 'ok';
  });

  it('refuses empty, oversized or malformed feedback, and the admin role', async () => {
    await send(base).expect(400);
    await send({ ...base, screen: '', note: 'x' }).expect(400);
    await send({ screen: '/consult', note: 'x' }).expect(400);
    await send({ ...base, note: 'x'.repeat(2001) }).expect(400);
    await send(base, Buffer.alloc(3)).expect(400);
    await send(base, Buffer.alloc(FEEDBACK_VOICE_MAX_BYTES + 2)).expect(413);
    await send({ ...base, note: 'x' }, undefined, admin).expect(403);
  });

  it('shows in the admin Feedback view, newest first', async () => {
    const v = (
      await http()
        .get('/admin/views/feedback')
        .query({ from: today, to: today })
        .set('Authorization', `Bearer ${admin}`)
        .expect(200)
    ).body as AdminViewData;
    const rows = v.tables.find((x) => x.id === 'feedback')!.rows;
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      doctor: 'Dr. Saiyam Shah',
      voice: '(could not be turned into text)',
      note: null,
    });
    expect(rows[3]).toMatchObject({
      screen: '/consult',
      note: 'Rx preview cut off the last line',
      voice: null,
    });
    expect(rows.map((r) => r.voice)).toContain('The print button did nothing');
    expect(v.tiles.find((x) => x.label === 'With a voice note')?.value).toBe(3);
  });

  describe('after each consult (DIG-92)', () => {
    const SAIYAM = seedUuid('user:saiyam');
    const G1 = seedUuid('patient:G1');
    const visit = async (status: 'draft' | 'signed') =>
      (
        await t.db
          .insertInto('visits')
          .values({
            patient_id: G1,
            doctor_id: SAIYAM,
            visit_date: today,
            status,
            signed_at: status === 'signed' ? new Date() : null,
          })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    const rate = (visitId: string, fields: Record<string, string>, voice?: Buffer, token = saiyam) => {
      let r = http().post(`/visits/${visitId}/feedback`).set('Authorization', `Bearer ${token}`);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      if (voice)
        r = r.attach('voice', voice, { filename: 'voice.pcm', contentType: 'application/octet-stream' });
      return r;
    };
    let signed: string;
    let other: string;

    beforeAll(async () => {
      signed = await visit('signed');
      other = await visit('signed');
    });

    it('takes one tap for "everything worked", and a resend replaces it', async () => {
      const first = await rate(signed, { outcome: 'worked' }).expect(200);
      expect(first.body).toEqual({
        visitId: signed,
        outcome: 'worked',
        areas: [],
        voiceStatus: 'none',
        transcript: null,
      });
      const again = await rate(
        signed,
        { outcome: 'not_worked', areas: 'rx,dictation,rx', note: 'Dictation missed the drug name twice' },
        pcm(2),
      ).expect(200);
      expect(again.body).toMatchObject({
        areas: ['dictation', 'rx'],
        voiceStatus: 'done',
        transcript: 'The print button did nothing',
      });
      const rows = await t.db
        .selectFrom('consult_feedback')
        .selectAll()
        .where('visit_id', '=', signed)
        .execute();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        outcome: 'not_worked',
        areas: ['dictation', 'rx'],
        voice_seconds: '2.0',
      });
      const audit = await t.db
        .selectFrom('audit_log')
        .select('entity_id')
        .where('action', '=', 'visit.feedback')
        .execute();
      expect(audit).toHaveLength(2);
    });

    it('is only for the visit’s own doctor, once signed, with valid answers', async () => {
      const samradnyee = await t.tokenFor('samradnyee');
      await rate(other, { outcome: 'worked' }, undefined, samradnyee).expect(403);
      await rate(other, { outcome: 'worked' }, undefined, admin).expect(403);
      await rate(await visit('draft'), { outcome: 'worked' }).expect(409);
      await rate('00000000-0000-4000-8000-000000000000', { outcome: 'worked' }).expect(404);
      await rate(other, { outcome: 'maybe' }).expect(400);
      await rate(other, { outcome: 'not_worked' }).expect(400);
      await rate(other, { outcome: 'not_worked', areas: 'printer' }).expect(400);
      await rate(other, { outcome: 'worked', areas: 'rx' }).expect(400);
      await rate(other, { outcome: 'worked' }, pcm(1)).expect(400);
    });

    it("counts per day and doctor and lists what didn't work in the Feedback view", async () => {
      await rate(other, { outcome: 'worked' }).expect(200);
      const v = (
        await http()
          .get('/admin/views/feedback')
          .query({ from: today, to: today })
          .set('Authorization', `Bearer ${admin}`)
          .expect(200)
      ).body as AdminViewData;
      expect(v.tables.find((x) => x.id === 'consults')!.rows).toEqual([
        {
          day: today,
          doctor: 'Dr. Saiyam Shah',
          worked: 1,
          notWorked: 1,
          dictation: 1,
          scan: 0,
          labs: 0,
          rx: 1,
          summary: 0,
          slow: 0,
          other: 0,
        },
      ]);
      expect(v.tables.find((x) => x.id === 'consult-issues')!.rows).toEqual([
        expect.objectContaining({
          visitId: signed,
          areas: 'Dictation, Prescription',
          note: 'Dictation missed the drug name twice',
          voice: 'The print button did nothing',
        }),
      ]);
      expect(v.tiles.find((x) => x.label === 'Everything worked')?.value).toBe(50);
    });
  });
});
