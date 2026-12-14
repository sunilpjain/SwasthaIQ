import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  CRASH_FRAME_MAX,
  CRASH_FRAMES_MAX,
  CRASH_KINDS,
  CRASH_NAME_MAX,
  CRASH_REPORTS_MAX,
  scrubCrashText,
  stackFrames,
  type CrashKind,
  type CrashReport,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { logger } from '../logging/logger';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bad(path: string, problem: string): never {
  throw new BadRequestException({ code: 'invalid_body', message: `${path} ${problem}` });
}

const text = (v: unknown, path: string, max: number): string => {
  if (typeof v !== 'string') bad(path, 'must be text');
  return v.slice(0, max);
};

/** Checks the phone's reports and scrubs them again here, so nothing unscrubbed is stored. */
export function parseCrashReports(body: unknown, now = new Date()): CrashReport[] {
  const list = (body as { reports?: unknown } | null)?.reports;
  if (!Array.isArray(list) || list.length > CRASH_REPORTS_MAX)
    bad('reports', `must be a list of at most ${CRASH_REPORTS_MAX}`);
  return (list as unknown[]).map((raw, i) => {
    const p = `reports[${i}]`;
    const r = (raw ?? {}) as Record<string, unknown>;
    if (typeof r.id !== 'string' || !UUID_RE.test(r.id)) bad(`${p}.id`, 'must be a UUID');
    if (typeof r.sessionId !== 'string' || !UUID_RE.test(r.sessionId))
      bad(`${p}.sessionId`, 'must be a UUID');
    if (!(CRASH_KINDS as readonly unknown[]).includes(r.kind))
      bad(`${p}.kind`, `must be one of ${CRASH_KINDS.join(', ')}`);
    const at = typeof r.at === 'string' ? new Date(r.at) : null;
    if (!at || Number.isNaN(at.getTime())) bad(`${p}.at`, 'must be an ISO time');
    if (!Array.isArray(r.frames)) bad(`${p}.frames`, 'must be a list');
    const freeze = r.freezeMs;
    if (freeze !== undefined && (typeof freeze !== 'number' || freeze < 0 || freeze > 86_400_000))
      bad(`${p}.freezeMs`, 'must be milliseconds');
    return {
      id: r.id.toLowerCase(),
      kind: r.kind as CrashKind,
      // Phone clocks drift: never in the future, kept within the last 30 days.
      at: new Date(
        Math.max(Math.min(at.getTime(), now.getTime()), now.getTime() - 30 * 86_400_000),
      ).toISOString(),
      sessionId: r.sessionId.toLowerCase(),
      screen: scrubCrashText(text(r.screen, `${p}.screen`, 200), 80),
      appVersion: scrubCrashText(text(r.appVersion, `${p}.appVersion`, 200), 80),
      name: scrubCrashText(text(r.name, `${p}.name`, 200), CRASH_NAME_MAX),
      message: scrubCrashText(text(r.message, `${p}.message`, 2000)),
      frames: (r.frames as unknown[])
        .slice(0, CRASH_FRAMES_MAX)
        .map((f, j) => scrubCrashText(text(f, `${p}.frames[${j}]`, 500), CRASH_FRAME_MAX, true)),
      ...(typeof freeze === 'number' ? { freezeMs: Math.round(freeze) } : {}),
    };
  });
}

/**
 * DIG-45: crash reports from the app, and the server's own unhandled errors. Stored scrubbed;
 * logged as ids and names only.
 */
@Injectable()
export class CrashReportsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async addFromApp(user: AuthUser, reports: CrashReport[]): Promise<{ recorded: number }> {
    if (!reports.length) return { recorded: 0 };
    const res = await this.db
      .insertInto('crash_reports')
      .values(
        reports.map((r) => ({
          id: r.id,
          source: 'app' as const,
          kind: r.kind,
          user_id: user.id,
          session_id: r.sessionId,
          at: r.at,
          screen: r.screen,
          app_version: r.appVersion,
          name: r.name,
          message: r.message,
          frames: r.frames,
          freeze_ms: r.freezeMs ?? null,
        })),
      )
      .onConflict((oc) => oc.column('id').doNothing())
      .executeTakeFirst();
    const recorded = Number(res.numInsertedOrUpdatedRows ?? 0);
    logger.info({ recorded, kinds: reports.map((r) => r.kind) }, 'app crash reports');
    return { recorded };
  }

  /** The server's own unhandled error on a route. Never fails the request it came from. */
  async addFromApi(e: {
    route: string;
    status: number;
    userId: string | null;
    error: unknown;
  }): Promise<void> {
    const err = e.error instanceof Error ? e.error : null;
    try {
      await this.db
        .insertInto('crash_reports')
        .values({
          id: randomUUID(),
          source: 'api',
          kind: 'error',
          user_id: e.userId,
          at: new Date(),
          screen: e.route.slice(0, 120),
          name: (err?.name ?? 'Error').slice(0, CRASH_NAME_MAX),
          // Server messages can quote stored values (e.g. a database error): not kept.
          message: '',
          frames: stackFrames(err?.stack),
          status_code: e.status,
        })
        .execute();
    } catch (failed) {
      logger.warn({ err: (failed as Error).name }, 'server error not recorded');
    }
  }
}
