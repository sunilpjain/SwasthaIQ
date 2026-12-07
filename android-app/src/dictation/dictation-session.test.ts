import { DictationSession, MAX_BUFFER_CHUNKS, type SocketLike } from './dictation-session';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: { event: string; data: Record<string, unknown> }[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as { event: string; data: Record<string, unknown> });
  }
  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
  /** Server side. */
  ready(): void {
    this.readyState = 1;
    this.emit('ready', { username: 'saiyam' });
  }
  emit(event: string, data: unknown): void {
    this.onmessage?.({ data: JSON.stringify({ event, data }) });
  }
  drop(code = 1006): void {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  events(): string[] {
    return this.sent.map((m) => m.event);
  }
}

const VISIT = '11111111-1111-4111-8111-111111111111';
const DICT = '22222222-2222-4222-8222-222222222222';
const flush = () => new Promise<void>((r) => setImmediate(() => r()));

function setup(
  o: {
    token?: string | null;
    micFails?: boolean;
    ensureVisit?: () => Promise<boolean>;
    section?: 'history' | 'orders';
  } = {},
) {
  const sockets: FakeSocket[] = [];
  const timers: (() => void)[] = [];
  const recorder = {
    running: false,
    start: jest.fn(async () => {
      if (o.micFails) throw new Error('busy');
      recorder.running = true;
    }),
    stop: jest.fn(async () => {
      recorder.running = false;
    }),
  };
  const activity = jest.fn();
  const s = new DictationSession(VISIT, {
    wsUrl: 'wss://x/ws',
    getToken: async () => (o.token === undefined ? 'tok' : o.token),
    openSocket: () => {
      const ws = new FakeSocket();
      sockets.push(ws);
      return ws;
    },
    recorder,
    ...(o.ensureVisit ? { ensureVisit: o.ensureVisit } : {}),
    ...(o.section ? { section: o.section } : {}),
    onActivity: activity,
    setTimeout: (fn) => {
      timers.push(fn);
      return timers.length;
    },
    clearTimeout: () => undefined,
  });
  return { s, sockets, timers, recorder, activity, last: () => sockets[sockets.length - 1]! };
}

async function started(t: ReturnType<typeof setup>, segments: unknown[] = []) {
  await t.s.start();
  await flush();
  t.last().ready();
  t.last().emit('dictation.started', { dictationId: DICT, segments, audioSeconds: 0 });
}

describe('DictationSession (DIG-56)', () => {
  it('records at once, buffers until the server is ready, then streams', async () => {
    const t = setup();
    await t.s.start();
    expect(t.recorder.start).toHaveBeenCalled();
    t.s.onChunk('AAAA', 0.2);
    t.s.onChunk('BBBB', 0.4);
    await flush();
    t.last().ready();
    expect(t.last().sent[0]).toEqual({ event: 'dictation.start', data: { visitId: VISIT } });
    t.last().emit('dictation.started', { dictationId: DICT, segments: [], audioSeconds: 0 });
    t.s.onChunk('CCCC', 0.1);
    expect(
      t
        .last()
        .sent.slice(1)
        .map((m) => m.data.audio),
    ).toEqual(['AAAA', 'BBBB', 'CCCC']);
    expect(t.s.view).toMatchObject({
      phase: 'recording',
      connection: 'online',
      dictationId: DICT,
      seconds: 0.3,
    });
    expect(t.s.view.levels).toEqual([0.2, 0.4, 0.1]);
  });

  it('shows partials and keeps finals in order, once each', async () => {
    const t = setup();
    await started(t);
    t.last().emit('dictation.partial', { dictationId: DICT, text: 'Pain for', language: 'en-IN' });
    expect(t.s.view.partial).toBe('Pain for');
    t.last().emit('dictation.final', { dictationId: DICT, seq: 2, text: 'No fever.', language: 'en-IN' });
    t.last().emit('dictation.final', {
      dictationId: DICT,
      seq: 1,
      text: 'Pain for 2 weeks.',
      language: 'en-IN',
    });
    t.last().emit('dictation.final', {
      dictationId: DICT,
      seq: 1,
      text: 'Pain for 2 weeks.',
      language: 'en-IN',
    });
    expect(t.s.view.segments.map((s) => s.seq)).toEqual([1, 2]);
    expect(t.s.view.partial).toBe('');
  });

  it('a new dictation on Orders & Rx says so; resuming it sends only its id (DIG-60)', async () => {
    const t = setup({ section: 'orders' });
    await started(t);
    expect(t.last().sent[0]).toEqual({
      event: 'dictation.start',
      data: { visitId: VISIT, section: 'orders' },
    });
    await t.s.pause();
    await t.s.resume();
    expect(t.last().sent.at(-1)).toEqual({
      event: 'dictation.start',
      data: { visitId: VISIT, dictationId: DICT },
    });
  });

  it('pause stops the mic and the engine run; resume continues the same dictation', async () => {
    const t = setup();
    await started(t);
    await t.s.pause();
    expect(t.recorder.running).toBe(false);
    expect(t.last().events().at(-1)).toBe('dictation.pause');
    t.s.onChunk('late', 0); // ignored while paused
    expect(
      t
        .last()
        .events()
        .filter((e) => e === 'dictation.audio'),
    ).toHaveLength(0);
    await t.s.resume();
    expect(t.recorder.running).toBe(true);
    expect(t.last().sent.at(-1)).toEqual({
      event: 'dictation.start',
      data: { visitId: VISIT, dictationId: DICT },
    });
  });

  it('keeps recording through a dropped connection and continues with the transcript so far', async () => {
    const t = setup();
    await started(t);
    t.last().emit('dictation.final', { dictationId: DICT, seq: 1, text: 'First.', language: null });
    t.last().drop();
    expect(t.s.view.connection).toBe('offline');
    t.s.onChunk('D1', 0);
    t.s.onChunk('D2', 0);
    expect(t.timers).toHaveLength(1);
    t.timers[0]!();
    await flush();
    const ws2 = t.last();
    ws2.ready();
    expect(ws2.sent[0]).toEqual({ event: 'dictation.start', data: { visitId: VISIT, dictationId: DICT } });
    ws2.emit('dictation.started', {
      dictationId: DICT,
      segments: [
        { seq: 1, text: 'First.', language: null },
        { seq: 2, text: 'Finished after the drop.', language: null },
      ],
      audioSeconds: 0.5,
    });
    expect(ws2.sent.slice(1).map((m) => m.data.audio)).toEqual(['D1', 'D2']);
    expect(t.s.view.segments.map((s) => s.text)).toEqual(['First.', 'Finished after the drop.']);
    expect(t.s.view.phase).toBe('recording');
  });

  it('pauses when 3 minutes of audio wait for the network', async () => {
    const t = setup();
    await started(t);
    t.last().drop();
    for (let i = 0; i < MAX_BUFFER_CHUNKS; i++) t.s.onChunk('x', 0);
    await flush();
    expect(t.s.view.phase).toBe('paused');
    expect(t.s.view.notice).toMatch(/No connection/);
  });

  it('stop sends what is buffered, then stop, and ends on "stopped"', async () => {
    const t = setup();
    await started(t);
    t.s.onChunk('E1', 0);
    await t.s.stop();
    expect(t.last().events().slice(-2)).toEqual(['dictation.audio', 'dictation.stop']);
    expect(t.s.view.phase).toBe('stopping');
    t.last().emit('dictation.stopped', { dictationId: DICT, audioSeconds: 0.1 });
    expect(t.s.view.phase).toBe('stopped');
    expect(t.last().closed).toBe(true);
  });

  it('pauses on an interruption (call, screen lock) with a reason for the doctor', async () => {
    const t = setup();
    await started(t);
    t.s.onInterrupted('background');
    await flush();
    expect(t.s.view.phase).toBe('paused');
    expect(t.s.view.notice).toMatch(/screen locked/);
  });

  it('pauses on a speech engine failure and lets the doctor resume', async () => {
    const t = setup();
    await started(t);
    t.last().emit('dictation.error', { code: 'engine_failed', message: 'x', fatal: false });
    await flush();
    expect(t.s.view.phase).toBe('paused');
    expect(t.s.view.notice).toMatch(/speech service stopped/);
    await t.s.resume();
    expect(t.last().events().at(-1)).toBe('dictation.start');
  });

  it('fails with a clear message on a fatal error', async () => {
    const t = setup();
    await t.s.start();
    await flush();
    t.last().ready();
    t.last().emit('dictation.error', { code: 'not_configured', message: 'x', fatal: true });
    expect(t.s.view).toMatchObject({ phase: 'failed', errorCode: 'not_configured' });
    expect(t.recorder.running).toBe(false);
  });

  it('fails when the microphone cannot start', async () => {
    const t = setup({ micFails: true });
    await t.s.start();
    expect(t.s.view).toMatchObject({ phase: 'failed', errorCode: 'mic_failed' });
    expect(t.sockets).toHaveLength(0);
  });

  it('asks to sign in again after repeated 4401s or without a token', async () => {
    const t = setup();
    await t.s.start();
    for (let i = 0; i < 3; i++) {
      await flush();
      t.last().drop(4401);
      t.timers.shift()?.();
    }
    expect(t.s.view).toMatchObject({ phase: 'failed', errorCode: 'signed_out' });

    const u = setup({ token: null });
    await u.s.start();
    await flush();
    expect(u.s.view).toMatchObject({ phase: 'failed', errorCode: 'signed_out' });
  });

  it('keeps the idle lock away while recording', async () => {
    const t = setup();
    await started(t);
    for (let i = 0; i < 100; i++) t.s.onChunk('x', 0);
    expect(t.activity).toHaveBeenCalledTimes(2);
  });

  it('saves the visit before connecting, and retries while that fails (DIG-56)', async () => {
    const results = [false, true];
    const ensureVisit = jest.fn(async () => results.shift() ?? true);
    const t = setup({ ensureVisit });
    await t.s.start();
    await flush();
    // The visit couldn't be saved (offline): no socket yet, recording goes on, a retry is waiting.
    expect(t.sockets).toHaveLength(0);
    expect(t.s.view).toMatchObject({ phase: 'recording', connection: 'offline' });
    t.s.onChunk('AAAA', 0.2);
    expect(t.timers).toHaveLength(1);

    t.timers[0]!();
    await flush();
    expect(ensureVisit).toHaveBeenCalledTimes(2);
    expect(t.sockets).toHaveLength(1);
    t.last().ready();
    expect(t.last().sent[0]).toEqual({ event: 'dictation.start', data: { visitId: VISIT } });
    t.last().emit('dictation.started', { dictationId: DICT, segments: [], audioSeconds: 0 });
    expect(t.last().events()).toEqual(['dictation.start', 'dictation.audio']);
  });

  it('opens one socket when connect is asked for twice while the visit saves (DIG-56)', async () => {
    let release: (ok: boolean) => void = () => undefined;
    const t = setup({ ensureVisit: () => new Promise<boolean>((r) => (release = r)) });
    await t.s.start();
    await t.s.pause();
    await t.s.resume();
    release(true);
    await flush();
    await flush();
    expect(t.sockets).toHaveLength(1);
  });
});
