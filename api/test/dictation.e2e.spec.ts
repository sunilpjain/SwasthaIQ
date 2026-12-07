import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Dictation } from '@swasthyaiq/shared';
import request from 'supertest';
import WebSocket from 'ws';
import type { SpeechCallbacks, SpeechEngine, SpeechSession } from '../src/dictation/speech-engine';
import { seedUuid } from '../src/seed/seed';
import { startApp, type TestApp } from './helpers';

/**
 * DIG-56/57: the dictation relay over /ws, with a fake speech engine. Every chunk gives a partial;
 * every 3rd chunk closes an utterance; finish() closes the last one.
 */
class FakeEngine implements SpeechEngine {
  readonly name = 'fake';
  available = true;
  opened = 0;
  bytes = 0;
  failOpen = false;
  live: { cb: SpeechCallbacks; finished: boolean }[] = [];

  open(cb: SpeechCallbacks): Promise<SpeechSession> {
    if (this.failOpen) return Promise.reject(new Error('connect_failed'));
    this.opened += 1;
    const s = { cb, finished: false };
    this.live.push(s);
    let words: string[] = [];
    const flush = () => {
      if (words.length) cb.final(`${words.join(' ')}.`, 'hi-IN');
      words = [];
    };
    return Promise.resolve({
      send: (pcm) => {
        this.bytes += pcm.length;
        words.push(`w${this.bytes / pcm.length}`);
        cb.partial(words.join(' '), 'hi-IN');
        if (words.length === 3) flush();
      },
      finish: async () => {
        flush();
        s.finished = true;
      },
      abort: () => {
        s.finished = true;
      },
    });
  }
}

interface Msg {
  event: string;
  data: Record<string, unknown>;
}

class Client {
  readonly messages: Msg[] = [];
  private waiters: { pred: (m: Msg) => boolean; resolve: (m: Msg) => void }[] = [];
  closeCode: number | null = null;

  constructor(readonly ws: WebSocket) {
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as Msg;
      this.messages.push(m);
      this.waiters = this.waiters.filter((w) => (w.pred(m) ? (w.resolve(m), false) : true));
    });
    ws.on('close', (code) => {
      this.closeCode = code;
    });
  }

  static open(url: string, tok: string): Promise<Client> {
    const c = new Client(new WebSocket(url, { headers: { Authorization: `Bearer ${tok}` } }));
    return c.next('ready').then(() => c);
  }

  next(event: string, pred: (m: Msg) => boolean = () => true): Promise<Msg> {
    const seen = this.messages.find((m) => m.event === event && pred(m) && !this.taken.has(m));
    if (seen) {
      this.taken.add(seen);
      return Promise.resolve(seen);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${event}`)), 3000);
      this.waiters.push({
        pred: (m) => m.event === event && pred(m),
        resolve: (m) => {
          clearTimeout(timer);
          this.taken.add(m);
          resolve(m);
        },
      });
    });
  }

  private taken = new Set<Msg>();

  send(event: string, data: unknown = {}): void {
    this.ws.send(JSON.stringify({ event, data }));
  }

  /** 100 ms of PCM silence per chunk. */
  audio(chunks: number, bytes = 3200): void {
    for (let i = 0; i < chunks; i++)
      this.send('dictation.audio', { audio: Buffer.alloc(bytes).toString('base64') });
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      this.ws.once('close', () => resolve());
      this.ws.close();
    });
  }
}

describe('Dictation relay (DIG-56/57)', () => {
  let t: TestApp;
  let engine: FakeEngine;
  let base: string;
  let visitId: string;
  let otherVisitId: string;
  let saiyam: string;
  let samradnyee: string;

  async function draftVisit(tok: string, patientId: string): Promise<string> {
    const id = randomUUID();
    await request(t.app.getHttpServer())
      .put(`/visits/${id}`)
      .set('Authorization', `Bearer ${tok}`)
      .send({ patientId, fields: [] })
      .expect(200);
    return id;
  }

  beforeAll(async () => {
    engine = new FakeEngine();
    t = await startApp(0, { speech: engine });
    await t.app.listen(0, '127.0.0.1');
    const { port } = t.app.getHttpServer().address() as AddressInfo;
    base = `ws://127.0.0.1:${port}/ws`;
    saiyam = await t.tokenFor('saiyam');
    samradnyee = await t.tokenFor('samradnyee');
    // Each doctor consults their own patients (DIG-96): G = gastro (Dr. Saiyam), E = eye.
    visitId = await draftVisit(saiyam, seedUuid('patient:G3'));
    otherVisitId = await draftVisit(samradnyee, seedUuid('patient:E3'));
  });

  afterAll(async () => {
    await t.app.close();
    await t.db.destroy();
  });

  it('streams partials and finals, pauses, continues, stops; saves the transcript in order', async () => {
    const c = await Client.open(base, saiyam);
    c.send('dictation.start', { visitId });
    const started = await c.next('dictation.started');
    const dictationId = started.data.dictationId as string;
    expect(started.data).toMatchObject({ segments: [], audioSeconds: 0 });

    c.audio(4);
    expect((await c.next('dictation.partial')).data).toMatchObject({
      dictationId,
      text: 'w1',
      language: 'hi-IN',
    });
    const f1 = await c.next('dictation.final');
    expect(f1.data).toMatchObject({ dictationId, seq: 1, text: 'w1 w2 w3.', language: 'hi-IN' });

    c.send('dictation.pause');
    const paused = await c.next('dictation.paused');
    expect(paused.data).toEqual({ dictationId, audioSeconds: 0.4 });
    expect((await c.next('dictation.final', (m) => m.data.seq === 2)).data.text).toBe('w4.');

    // Continue the same dictation (as after a pause or a reconnect): numbering goes on.
    c.send('dictation.start', { visitId, dictationId });
    const resumed = await c.next(
      'dictation.started',
      (m) => m.data.dictationId === dictationId && m !== started,
    );
    expect(resumed.data.segments).toEqual([
      { seq: 1, text: 'w1 w2 w3.', language: 'hi-IN' },
      { seq: 2, text: 'w4.', language: 'hi-IN' },
    ]);
    c.audio(1);
    c.send('dictation.stop');
    expect((await c.next('dictation.stopped')).data).toEqual({ dictationId, audioSeconds: 0.5 });
    await c.close();

    const res = await request(t.app.getHttpServer())
      .get(`/visits/${visitId}/dictations`)
      .set('Authorization', `Bearer ${saiyam}`)
      .expect(200);
    const list = res.body as Dictation[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: dictationId,
      visitId,
      section: 'history',
      status: 'stopped',
      audioSeconds: 0.5,
    });
    expect(list[0]!.segments.map((s) => s.seq)).toEqual([1, 2, 3]);

    // Usage per engine run (seconds and cost), and the start/stop in the audit log; no text.
    const usage = await t.db
      .selectFrom('usage_events')
      .select(['event_type', 'units', 'unit_type', 'meta'])
      .where('event_type', '=', 'stt.fake')
      .execute();
    expect(usage.map((u) => Number(u.units))).toEqual([0.4, 0.1]);
    expect(usage[0]!.unit_type).toBe('audio_seconds');
    expect(JSON.stringify(usage)).not.toContain('w1');
    const audit = await t.db
      .selectFrom('audit_log')
      .select(['action', 'entity_id'])
      .where('entity_type', '=', 'dictation')
      .orderBy('id')
      .execute();
    expect(audit).toEqual([
      { action: 'dictation.start', entity_id: dictationId },
      { action: 'dictation.stop', entity_id: dictationId },
    ]);
  });

  it('keeps the dictation open when the socket drops, and continues on a new socket', async () => {
    const c1 = await Client.open(base, saiyam);
    c1.send('dictation.start', { visitId });
    const dictationId = (await c1.next('dictation.started')).data.dictationId as string;
    c1.audio(3);
    await c1.next('dictation.final');
    await c1.close();

    const c2 = await Client.open(base, saiyam);
    c2.send('dictation.start', { visitId, dictationId });
    const again = await c2.next('dictation.started');
    expect(again.data).toMatchObject({ dictationId, audioSeconds: 0.3 });
    expect((again.data.segments as unknown[]).length).toBe(1);
    c2.send('dictation.stop');
    await c2.next('dictation.stopped');
    await c2.close();
  });

  it('keeps the page a dictation was made on: Consult or Orders & Rx (DIG-60)', async () => {
    const v = await draftVisit(saiyam, seedUuid('patient:G3'));
    const c = await Client.open(base, saiyam);
    c.send('dictation.start', { visitId: v, section: 'nope' });
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'invalid_input' });

    c.send('dictation.start', { visitId: v, section: 'orders' });
    const orders = (await c.next('dictation.started')).data.dictationId as string;
    c.send('dictation.stop');
    await c.next('dictation.stopped');
    // Without a section, a new dictation is on the Consult page (older app builds).
    c.send('dictation.start', { visitId: v });
    const consult = (await c.next('dictation.started', (m) => m.data.dictationId !== orders)).data
      .dictationId as string;
    c.send('dictation.stop');
    await c.next('dictation.stopped');
    await c.close();

    const list = (
      await request(t.app.getHttpServer())
        .get(`/visits/${v}/dictations`)
        .set('Authorization', `Bearer ${saiyam}`)
        .expect(200)
    ).body as Dictation[];
    expect(list.map((d) => [d.id, d.section])).toEqual([
      [orders, 'orders'],
      [consult, 'history'],
    ]);
  });

  it('refuses audio before start, bad input, other doctors’ visits and signed visits', async () => {
    const c = await Client.open(base, saiyam);
    c.audio(1);
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'not_started', fatal: false });

    c.send('dictation.start', { visitId: 'nope' });
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'invalid_input' });

    c.send('dictation.start', { visitId: otherVisitId });
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'not_your_visit', fatal: true });

    c.send('dictation.start', { visitId: '00000000-0000-4000-8000-000000000000' });
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'not_found' });

    c.send('dictation.start', { visitId });
    await c.next('dictation.started');
    c.send('dictation.audio', { audio: '***' });
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'invalid_input' });
    c.audio(1, 16002); // over 0.5 s
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'invalid_input' });
    c.send('dictation.stop');
    await c.next('dictation.stopped');

    const signed = await t.db
      .selectFrom('visits')
      .select('id')
      .where('status', '=', 'signed')
      .where(
        'doctor_id',
        '=',
        (
          await t.db
            .selectFrom('users')
            .select('id')
            .where('username', '=', 'saiyam')
            .executeTakeFirstOrThrow()
        ).id,
      )
      .executeTakeFirstOrThrow();
    c.send('dictation.start', { visitId: signed.id });
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'visit_signed', fatal: true });
    await c.close();
  });

  it('tells the phone when the speech engine fails, and recovers on start', async () => {
    const c = await Client.open(base, saiyam);
    c.send('dictation.start', { visitId });
    const dictationId = (await c.next('dictation.started')).data.dictationId as string;
    engine.failOpen = true;
    c.audio(1);
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'engine_failed', fatal: false });
    c.audio(1);
    expect((await c.next('dictation.error', (m) => m.data.code === 'not_started')).data.fatal).toBe(false);

    engine.failOpen = false;
    c.send('dictation.start', { visitId, dictationId });
    await c.next('dictation.started');
    c.audio(3);
    await c.next('dictation.final');
    c.send('dictation.stop');
    await c.next('dictation.stopped');
    await c.close();
  });

  it('answers not_configured when no speech engine is set up', async () => {
    engine.available = false;
    const c = await Client.open(base, saiyam);
    c.send('dictation.start', { visitId });
    expect((await c.next('dictation.error')).data).toMatchObject({ code: 'not_configured', fatal: true });
    await c.close();
    engine.available = true;
  });

  it('lists dictations only for the visit’s doctor', async () => {
    await request(t.app.getHttpServer())
      .get(`/visits/${visitId}/dictations`)
      .set('Authorization', `Bearer ${samradnyee}`)
      .expect(403);
    await request(t.app.getHttpServer())
      .get(`/visits/00000000-0000-4000-8000-000000000000/dictations`)
      .set('Authorization', `Bearer ${saiyam}`)
      .expect(404);
    await request(t.app.getHttpServer())
      .get(`/visits/${visitId}/dictations`)
      .set('Authorization', `Bearer ${await t.tokenFor('admin')}`)
      .expect(403);
  });
});
