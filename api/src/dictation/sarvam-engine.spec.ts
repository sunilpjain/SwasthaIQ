import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { SarvamSpeechEngine, sarvamUrl } from './sarvam-engine';

/** A stand-in for Sarvam's realtime endpoint: the messages DIG-25 recorded from the real one. */
function fakeSarvam(onAudio: (ws: WebSocket, msg: Record<string, unknown>, n: number) => void) {
  const wss = new WebSocketServer({ port: 0 });
  const seen: { key: string | undefined; url: string | undefined; messages: Record<string, unknown>[] } = {
    key: undefined,
    url: undefined,
    messages: [],
  };
  wss.on('connection', (ws, req) => {
    seen.key = req.headers['api-subscription-key'] as string | undefined;
    seen.url = req.url;
    let n = 0;
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as Record<string, unknown>;
      seen.messages.push(m);
      if (m.event === 'end') {
        ws.send(JSON.stringify({ event: 'transcript.final', text: 'last words.', language: 'mr-IN' }));
        ws.send(JSON.stringify({ event: 'session.end', audio_duration_s: 1 }));
        ws.close(1000);
      } else onAudio(ws, m, ++n);
    });
  });
  const url = () => `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/`;
  return { wss, seen, url };
}

describe('SarvamSpeechEngine (DIG-57)', () => {
  it('uses the DIG-25 settings', () => {
    const u = new URL(sarvamUrl());
    expect(Object.fromEntries(u.searchParams)).toEqual({
      model: 'saaras:v4',
      language_code: 'auto',
      mode: 'codemix',
      stream_type: 'fast',
      sample_rate: '16000',
      encoding: 'linear16',
    });
    expect(u.searchParams.has('keyterms')).toBe(false);
  });

  it('sends base64 audio with the key, relays partials and finals, flushes on finish', async () => {
    const s = fakeSarvam((ws, _m, n) => {
      ws.send(JSON.stringify({ event: 'transcript.partial', text: ` part ${n} `, language: 'hi-IN' }));
      if (n === 2) ws.send(JSON.stringify({ event: 'transcript.final', text: 'first.', language: 'hi-IN' }));
    });
    const got: string[] = [];
    const failed: string[] = [];
    const engine = new SarvamSpeechEngine('sk-test', s.url());
    const session = await engine.open({
      partial: (t, l) => got.push(`p:${t}:${l}`),
      final: (t, l) => got.push(`f:${t}:${l}`),
      failed: (c) => failed.push(c),
    });
    session.send(Buffer.from([1, 2, 3, 4]));
    session.send(Buffer.from([5, 6]));
    await new Promise((r) => setTimeout(r, 100));
    await session.finish();
    s.wss.close();

    expect(s.seen.key).toBe('sk-test');
    expect(s.seen.messages[0]).toEqual({
      event: 'audio_input',
      audio: Buffer.from([1, 2, 3, 4]).toString('base64'),
    });
    // One second of silence in 10 chunks, then "end".
    expect(s.seen.messages.filter((m) => m.event === 'audio_input')).toHaveLength(12);
    expect(s.seen.messages.at(-1)).toEqual({ event: 'end' });
    expect(got.slice(0, 3)).toEqual(['p:part 1:hi-IN', 'p:part 2:hi-IN', 'f:first.:hi-IN']);
    expect(got.at(-1)).toBe('f:last words.:mr-IN');
    expect(failed).toEqual([]);
  });

  it('reports an engine error with a fixed label', async () => {
    const s = fakeSarvam((ws) => {
      ws.send(JSON.stringify({ event: 'error', code: 'quota', message: 'secret details' }));
    });
    const failed: string[] = [];
    const session = await new SarvamSpeechEngine('k', s.url()).open({
      partial: () => undefined,
      final: () => undefined,
      failed: (c) => failed.push(c),
    });
    session.send(Buffer.alloc(2));
    await new Promise((r) => setTimeout(r, 100));
    expect(failed).toEqual(['engine_quota']);
    await session.finish(); // already closed: resolves straight away
    s.wss.close();
  });

  it('keeps the session open on a non-fatal error (one chunk refused)', async () => {
    const s = fakeSarvam((ws, _m, n) => {
      if (n === 1) ws.send(JSON.stringify({ event: 'error', code: 'chunk_too_large', is_fatal: false }));
      else ws.send(JSON.stringify({ event: 'transcript.final', text: 'still here.', language: 'en-IN' }));
    });
    const failed: string[] = [];
    const finals: string[] = [];
    const session = await new SarvamSpeechEngine('k', s.url()).open({
      partial: () => undefined,
      final: (t) => finals.push(t),
      failed: (c) => failed.push(c),
    });
    session.send(Buffer.alloc(2));
    session.send(Buffer.alloc(2));
    await new Promise((r) => setTimeout(r, 100));
    await session.finish();
    s.wss.close();
    expect(failed).toEqual([]);
    expect(finals[0]).toBe('still here.');
  });

  it('reports an unexpected close', async () => {
    const s = fakeSarvam((ws) => ws.close(1011));
    const failed: string[] = [];
    const session = await new SarvamSpeechEngine('k', s.url()).open({
      partial: () => undefined,
      final: () => undefined,
      failed: (c) => failed.push(c),
    });
    session.send(Buffer.alloc(2));
    await new Promise((r) => setTimeout(r, 100));
    expect(failed).toEqual(['engine_closed_1011']);
    s.wss.close();
  });

  it('rejects when it cannot connect', async () => {
    await expect(
      new SarvamSpeechEngine('k', 'ws://127.0.0.1:1/').open({
        partial: () => undefined,
        final: () => undefined,
        failed: () => undefined,
      }),
    ).rejects.toThrow('connect_failed');
  });
});
