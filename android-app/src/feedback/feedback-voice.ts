import { DICTATION_CHUNK_MS, FEEDBACK_VOICE_MAX_SECONDS } from '@swasthyaiq/shared';

/** DIG-78: the recorder's base64 PCM chunks joined into one buffer to upload. */
export function joinPcm(chunks: string[]): Uint8Array {
  const parts = chunks.map((c) => {
    const bin = atob(c);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  });
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

/** Chunks are 100 ms each; recording stops at the limit. */
export const MAX_VOICE_CHUNKS = (FEEDBACK_VOICE_MAX_SECONDS * 1000) / DICTATION_CHUNK_MS;

export function voiceSeconds(chunks: number): number {
  return Math.round((chunks * DICTATION_CHUNK_MS) / 100) / 10;
}

/** "0:07 of 0:30" */
export function voiceClock(chunks: number): string {
  const s = Math.floor((chunks * DICTATION_CHUNK_MS) / 1000);
  return `0:${String(s).padStart(2, '0')} of 0:${FEEDBACK_VOICE_MAX_SECONDS}`;
}

/** The version the admin sees: app version, environment and the over-the-air update, if any. */
export function appVersionLabel(o: { version: string | null; env: string; updateId: string | null }): string {
  return `${o.version ?? '?'} · ${o.env} · ${o.updateId ? o.updateId.slice(0, 8) : 'built-in'}`;
}

/** DIG-92: tap an area chip on or off. */
export function toggleArea<T>(areas: T[], a: T): T[] {
  return areas.includes(a) ? areas.filter((x) => x !== a) : [...areas, a];
}
