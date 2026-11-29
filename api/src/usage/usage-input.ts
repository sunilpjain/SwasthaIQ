import { BadRequestException } from '@nestjs/common';
import { APP_EVENT_TYPES, CAPTURE_SOURCES, LANGUAGES, type AppEvent } from '@swasthyaiq/shared';

/**
 * DIG-42: checks for app usage events. Only known keys with ids, numbers or fixed labels are
 * kept, so no clinical text can reach usage_events. Messages name the path only.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LABEL_RE = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const CODE_RE = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_EVENTS = 50;
const KEYS = new Set([
  'type',
  'at',
  'visitId',
  'seconds',
  'count',
  'source',
  'field',
  'language',
  'code',
  'screen',
]);

function bad(path: string, problem: string): never {
  throw new BadRequestException({ code: 'invalid_body', message: `${path} ${problem}` });
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function oneOf<T extends string>(v: unknown, path: string, options: readonly T[]): T {
  if (typeof v !== 'string' || !(options as readonly string[]).includes(v)) {
    bad(path, `must be one of ${options.join(', ')}`);
  }
  return v as T;
}

function num(v: unknown, path: string, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max)
    bad(path, `must be a number 0–${max}`);
  return Math.round(v * 10) / 10;
}

export function parseEvents(body: unknown, now = new Date()): AppEvent[] {
  if (!isObject(body) || !Array.isArray(body.events)) bad('events', 'must be a list');
  const list = body.events as unknown[];
  if (list.length > MAX_EVENTS) bad('events', `must have at most ${MAX_EVENTS}`);
  return list.map((e, i) => {
    const p = `events[${i}]`;
    if (!isObject(e)) bad(p, 'must be an object');
    for (const k of Object.keys(e)) if (!KEYS.has(k)) bad(`${p}.${k}`, 'is not allowed');
    const at = typeof e.at === 'string' ? new Date(e.at) : null;
    if (!at || Number.isNaN(at.getTime())) bad(`${p}.at`, 'must be an ISO time');
    const out: AppEvent = {
      type: oneOf(e.type, `${p}.type`, APP_EVENT_TYPES),
      // Device clocks drift: never in the future, never more than a week old.
      at: new Date(Math.min(at.getTime(), now.getTime())).toISOString(),
    };
    if (now.getTime() - at.getTime() > 7 * 86_400_000) bad(`${p}.at`, 'is more than a week old');
    if (e.visitId !== undefined && e.visitId !== null) {
      if (typeof e.visitId !== 'string' || !UUID_RE.test(e.visitId)) bad(`${p}.visitId`, 'must be a UUID');
      out.visitId = e.visitId.toLowerCase();
    }
    if (e.seconds !== undefined) out.seconds = num(e.seconds, `${p}.seconds`, 86_400);
    if (e.count !== undefined) out.count = num(e.count, `${p}.count`, 10_000);
    if (e.source !== undefined) out.source = oneOf(e.source, `${p}.source`, CAPTURE_SOURCES);
    if (e.language !== undefined) out.language = oneOf(e.language, `${p}.language`, LANGUAGES);
    for (const k of ['field', 'screen'] as const) {
      if (e[k] !== undefined) {
        if (typeof e[k] !== 'string' || !LABEL_RE.test(e[k] as string))
          bad(`${p}.${k}`, 'must be a short key');
        out[k] = e[k] as string;
      }
    }
    if (e.code !== undefined) {
      if (typeof e.code !== 'string' || !CODE_RE.test(e.code)) bad(`${p}.code`, 'must be a short code');
      out.code = e.code;
    }
    return out;
  });
}
