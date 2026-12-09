import request from 'supertest';
import type { AdminViewData, FeedbackResult } from '@swasthyaiq/shared';
import { FEEDBACK_VOICE_MAX_BYTES } from '@swasthyaiq/shared';
import type { SpeechCallbacks, SpeechEngine, SpeechSession } from '../src/dictation/speech-engine';
import { logger } from '../src/logging/logger';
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
    const rows = v.tables[0]!.rows;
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
});
