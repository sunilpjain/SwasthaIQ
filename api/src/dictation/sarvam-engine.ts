import WebSocket from 'ws';
import { DICTATION_SAMPLE_RATE } from '@swasthyaiq/shared';
import type { SpeechCallbacks, SpeechEngine, SpeechSession } from './speech-engine';

/**
 * Sarvam realtime speech-to-text (DIG-25 decision): saaras:v4, language auto-detected, codemix
 * (English medical words stay in Latin script inside Indic sentences), fast stream. No shared
 * term list: it made the doctors' real recordings worse.
 */
export const SARVAM_STT_URL = 'wss://api.sarvam.ai/speech-to-text-realtime/ws';

const CONNECT_TIMEOUT_MS = 10_000;
const FINISH_TIMEOUT_MS = 8_000;
/** Silence sent before "end" so voice detection closes the last utterance (DIG-25 spike). */
const TAIL_SILENCE_MS = 1_000;

export function sarvamUrl(base = SARVAM_STT_URL): string {
  const params = new URLSearchParams({
    model: 'saaras:v4',
    language_code: 'auto',
    mode: 'codemix',
    stream_type: 'fast',
    sample_rate: String(DICTATION_SAMPLE_RATE),
    encoding: 'linear16',
  });
  return `${base}?${params}`;
}

interface SarvamMessage {
  event?: string;
  text?: unknown;
  language?: unknown;
  code?: unknown;
  /** Errors: false for ones the session survives (chunk_too_large, invalid_config). */
  is_fatal?: unknown;
}

const lang = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export class SarvamSpeechEngine implements SpeechEngine {
  readonly name = 'sarvam';
  readonly available = true;

  constructor(
    private readonly apiKey: string,
    private readonly url = sarvamUrl(),
  ) {}

  open(cb: SpeechCallbacks): Promise<SpeechSession> {
    const ws = new WebSocket(this.url, { headers: { 'API-SUBSCRIPTION-KEY': this.apiKey } });
    let finishing: (() => void) | null = null;
    let done = false;
    const close = (failCode: string | null) => {
      if (done) return;
      done = true;
      if (failCode) cb.failed(failCode);
      finishing?.();
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.terminate();
    };

    ws.on('message', (raw) => {
      let m: SarvamMessage;
      try {
        m = JSON.parse(raw.toString()) as SarvamMessage;
      } catch {
        return;
      }
      if (m.event === 'transcript.partial') cb.partial(String(m.text ?? '').trim(), lang(m.language));
      else if (m.event === 'transcript.final') cb.final(String(m.text ?? '').trim(), lang(m.language));
      else if (m.event === 'error') {
        // A non-fatal error (e.g. one chunk refused) leaves the session open.
        if (m.is_fatal !== false)
          close(`engine_${typeof m.code === 'string' ? m.code : 'error'}`.slice(0, 40));
      } else if (m.event === 'session.end') close(null);
    });

    return new Promise<SpeechSession>((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error('connect_timeout'));
      }, CONNECT_TIMEOUT_MS);
      ws.once('unexpected-response', (_req, res) => {
        clearTimeout(timer);
        ws.terminate();
        reject(new Error(`connect_http_${res.statusCode ?? 0}`));
      });
      ws.once('error', () => {
        clearTimeout(timer);
        reject(new Error('connect_failed'));
      });
      ws.once('open', () => {
        clearTimeout(timer);
        ws.on('error', () => close('engine_socket_error'));
        ws.on('close', (code) =>
          close(finishing || code === 1000 || code === 1005 ? null : `engine_closed_${code}`),
        );
        resolve({
          send: (pcm) => {
            if (!done && ws.readyState === WebSocket.OPEN)
              ws.send(JSON.stringify({ event: 'audio_input', audio: pcm.toString('base64') }));
          },
          finish: () =>
            new Promise<void>((res) => {
              if (done) return res();
              const t = setTimeout(() => close(null), FINISH_TIMEOUT_MS);
              finishing = () => {
                clearTimeout(t);
                res();
              };
              const silence = Buffer.alloc((DICTATION_SAMPLE_RATE * 2 * TAIL_SILENCE_MS) / 1000 / 10);
              for (let i = 0; i < 10 && ws.readyState === WebSocket.OPEN; i++)
                ws.send(JSON.stringify({ event: 'audio_input', audio: silence.toString('base64') }));
              if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event: 'end' }));
            }),
          abort: () => close(null),
        });
      });
    });
  }
}
