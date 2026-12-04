/**
 * DIG-56/57 live check (run with ts-node: Nest needs decorator metadata, which tsx does not emit): the real dictation relay with the real Sarvam engine, end to end over
 * the /ws socket, the way the phone uses it. Synthetic clips only (the DIG-25 TTS clips).
 *
 *   pnpm --filter api dictation-live            # all clips
 *   pnpm --filter api dictation-live mr-eye     # one clip
 *
 * Needs the local test database (pnpm db:up; it is wiped and re-seeded, like the tests) and the
 * Sarvam key: SARVAM_API_KEY, or Secrets Manager swasthyaiq-dev/app (never printed). The clips are
 * api/scripts/spike-sarvam/out/audio/*.wav; make them with the DIG-25 spike script if missing.
 * Each clip is streamed in real time (100 ms chunks), paused for 2 s half-way and resumed, then
 * stopped. Costs about ₹0.10 per clip.
 *
 * The network must keep long WebSockets alive. On 4 Dec 2026 a home network dropped Sarvam's
 * keepalives (no final text, close 1011 "keepalive ping timeout") while the same check from the
 * dev server in AWS Mumbai worked; if finals never arrive here, try another network first.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import {
  DICTATION_CHUNK_MS,
  DICTATION_SAMPLE_RATE,
  dictationLanguages,
  dictationText,
} from '@swasthyaiq/shared';
import { sql } from 'kysely';
import WebSocket from 'ws';
import { SarvamSpeechEngine } from '../../src/dictation/sarvam-engine';
import { seedUuid } from '../../src/seed/seed';
import { startApp } from '../../test/helpers';

const AUDIO = join(__dirname, '..', 'spike-sarvam', 'out', 'audio');
const BYTES_PER_CHUNK = (DICTATION_SAMPLE_RATE * 2 * DICTATION_CHUNK_MS) / 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sarvamKey(): Promise<string> {
  if (process.env.SARVAM_API_KEY) return process.env.SARVAM_API_KEY;
  const sm = new SecretsManagerClient({ region: 'ap-south-1' });
  const res = await sm.send(new GetSecretValueCommand({ SecretId: 'swasthyaiq-dev/app' }));
  const key = (JSON.parse(res.SecretString ?? '{}') as { sarvamApiKey?: string }).sarvamApiKey;
  if (!key || key === 'SET-ME') throw new Error('no Sarvam key in swasthyaiq-dev/app');
  return key;
}

function pcmFromWav(wav: Buffer): Buffer {
  let off = 12;
  while (off + 8 <= wav.length) {
    const id = wav.toString('ascii', off, off + 4);
    const size = wav.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      const ch = wav.readUInt16LE(body + 2);
      const rate = wav.readUInt32LE(body + 4);
      const bits = wav.readUInt16LE(body + 14);
      if (ch !== 1 || rate !== DICTATION_SAMPLE_RATE || bits !== 16)
        throw new Error('need 16 kHz mono 16-bit WAV');
    }
    if (id === 'data') return wav.subarray(body, size ? Math.min(body + size, wav.length) : wav.length);
    off = body + size + (size % 2);
  }
  throw new Error('no data chunk');
}

interface Msg {
  event: string;
  data: Record<string, unknown>;
}

class Phone {
  readonly log: { at: number; m: Msg }[] = [];
  private waiters: { event: string; resolve: (m: Msg) => void }[] = [];
  constructor(readonly ws: WebSocket) {
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString()) as Msg;
      this.log.push({ at: performance.now(), m });
      this.waiters = this.waiters.filter((w) => (w.event === m.event ? (w.resolve(m), false) : true));
    });
  }
  next(event: string, ms = 20_000): Promise<Msg> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no ${event} within ${ms} ms`)), ms);
      this.waiters.push({
        event,
        resolve: (m) => {
          clearTimeout(t);
          resolve(m);
        },
      });
    });
  }
  send(event: string, data: unknown = {}): void {
    this.ws.send(JSON.stringify({ event, data }));
  }
  /** Streams PCM in real time; returns when the first chunk was sent. */
  async stream(pcm: Buffer): Promise<number> {
    const start = performance.now();
    for (let i = 0, n = 0; i < pcm.length; i += BYTES_PER_CHUNK, n++) {
      this.send('dictation.audio', { audio: pcm.subarray(i, i + BYTES_PER_CHUNK).toString('base64') });
      await sleep(Math.max(0, start + (n + 1) * DICTATION_CHUNK_MS - performance.now()));
    }
    return start;
  }
}

async function main(): Promise<void> {
  const only = process.argv[2];
  if (!existsSync(AUDIO)) throw new Error(`no clips in ${AUDIO}; run the DIG-25 spike script first`);
  const clips = readdirSync(AUDIO)
    .filter((f) => f.endsWith('.wav'))
    .map((f) => f.replace(/\.wav$/, ''))
    .filter((c) => !only || c === only);

  const t = await startApp(0, { speech: new SarvamSpeechEngine(await sarvamKey()) });
  await t.app.listen(0, '127.0.0.1');
  const { port } = t.app.getHttpServer().address() as AddressInfo;
  const base = `ws://127.0.0.1:${port}/ws`;
  const rows: string[] = [];

  try {
    for (const clip of clips) {
      const doctor = clip.includes('eye') ? 'samradnyee' : 'saiyam';
      const patient = seedUuid(clip.includes('eye') ? 'patient:E3' : 'patient:G3');
      const tok = await t.tokenFor(doctor);
      const visitId = randomUUID();
      const http = await fetch(`http://127.0.0.1:${port}/visits/${visitId}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
        body: JSON.stringify({ patientId: patient, fields: [] }),
      });
      if (!http.ok) throw new Error(`draft save ${http.status}`);

      const pcm = pcmFromWav(readFileSync(join(AUDIO, `${clip}.wav`)));
      const half = Math.floor(pcm.length / 2 / BYTES_PER_CHUNK) * BYTES_PER_CHUNK;
      const ws = new WebSocket(base, { headers: { Authorization: `Bearer ${tok}` } });
      const phone = new Phone(ws);
      await phone.next('ready');
      phone.send('dictation.start', { visitId });
      const started = await phone.next('dictation.started');
      const dictationId = started.data.dictationId as string;

      const t0 = await phone.stream(pcm.subarray(0, half));
      phone.send('dictation.pause');
      await phone.next('dictation.paused');
      await sleep(2000);
      phone.send('dictation.start', { visitId, dictationId });
      await phone.next('dictation.started');
      await phone.stream(pcm.subarray(half));
      const lastAudio = performance.now();
      phone.send('dictation.stop');
      const stopped = await phone.next('dictation.stopped');
      ws.close();

      const firstWord = phone.log.find(
        (e) => (e.m.event === 'dictation.partial' || e.m.event === 'dictation.final') && e.m.data.text,
      );
      const finals = phone.log.filter((e) => e.m.event === 'dictation.final');
      const errors = phone.log.filter((e) => e.m.event === 'dictation.error').map((e) => e.m.data.code);
      const lastFinal = finals.at(-1);
      const list = (await (
        await fetch(`http://127.0.0.1:${port}/visits/${visitId}/dictations`, {
          headers: { Authorization: `Bearer ${tok}` },
        })
      ).json()) as { segments: { seq: number; text: string; language: string | null }[] }[];
      const segs = list[0]?.segments ?? [];
      const usage = await t.db
        .selectFrom('usage_events')
        .select(['units', 'cost_inr'])
        .where('event_type', '=', 'stt.sarvam')
        .where(sql<string>`meta->>'dictationId'`, '=', dictationId)
        .execute();

      console.log(`\n## ${clip} (${(pcm.length / (DICTATION_SAMPLE_RATE * 2)).toFixed(1)} s, ${doctor})`);
      console.log(dictationText(segs));
      rows.push(
        `| ${clip} | ${firstWord ? Math.round(firstWord.at - t0) : '–'} ms | ` +
          `${lastFinal ? Math.round(lastFinal.at - lastAudio) : '–'} ms | ${segs.length} | ` +
          `${dictationLanguages(segs).join(', ') || '–'} | ${String(stopped.data.audioSeconds)} s | ` +
          `${usage.length} runs, ₹${usage.reduce((s, u) => s + Number(u.cost_inr), 0).toFixed(2)} | ` +
          `${errors.length ? errors.join(', ') : 'none'} |`,
      );
    }
  } finally {
    await t.app.close();
    await t.db.destroy();
  }

  console.log(
    '\n| Clip | First word | Last final after audio | Segments | Languages | Audio | Usage | Errors |',
  );
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const r of rows) console.log(r);
}

main().catch((err: unknown) => {
  console.error((err as Error).message);
  process.exit(1);
});
