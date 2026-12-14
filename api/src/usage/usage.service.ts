import { Inject, Injectable } from '@nestjs/common';
import type { AppEvent, UsageRow } from '@swasthyaiq/shared';
import { sql } from 'kysely';
import { DB, type Db } from '../db/database';
import { logger } from '../logging/logger';

/** Ids, numbers and fixed labels only (DIG-42). */
export type UsageMeta = Record<string, string | number | boolean | null | Record<string, number>>;

/**
 * The validation metrics log (DIG-42) and, from Sprint 4, the units of every AI call. Recording
 * never fails the request: a lost metric is logged and dropped.
 */
@Injectable()
export class UsageService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async record(
    userId: string | null,
    eventType: string,
    meta: UsageMeta = {},
    o: { units?: number; unitType?: string; costInr?: number; at?: Date } = {},
  ): Promise<void> {
    try {
      await this.db
        .insertInto('usage_events')
        .values({
          user_id: userId,
          event_type: eventType,
          units: String(o.units ?? 0),
          unit_type: o.unitType ?? null,
          cost_inr: o.costInr === undefined ? null : String(o.costInr),
          meta: JSON.stringify(meta),
          ...(o.at ? { at: o.at } : {}),
        })
        .execute();
    } catch (err) {
      logger.warn({ eventType, err: (err as Error).message }, 'usage event not recorded');
    }
  }

  /** App events, already checked by parseEvents (no clinical text). */
  async recordApp(userId: string, events: AppEvent[]): Promise<{ recorded: number }> {
    if (!events.length) return { recorded: 0 };
    await this.db
      .insertInto('usage_events')
      .values(
        events.map(({ type, at, ...meta }) => ({
          user_id: userId,
          // Types such as "app.error" already carry the prefix (DIG-45 fix: they were stored as "app.app.error").
          event_type: type.startsWith('app.') ? type : `app.${type}`,
          units: '0',
          unit_type: null,
          cost_inr: null,
          meta: JSON.stringify(meta),
          at: new Date(at),
        })),
      )
      .execute();
    return { recorded: events.length };
  }

  /**
   * Counts per IST day, user and event type between two IST dates (inclusive), optionally for one
   * doctor. Averages the duration where the event carries one (seconds or consultSeconds).
   */
  async summary(from: string, to: string, userId?: string): Promise<UsageRow[]> {
    const rows = await sql<{
      day: string;
      user_id: string | null;
      username: string | null;
      event_type: string;
      count: string;
      avg_seconds: string | null;
      units: string;
      unit_type: string | null;
      cost_inr: string | null;
    }>`
      SELECT to_char(e.at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
             e.user_id, u.username, e.event_type, count(*) AS count,
             avg(coalesce((e.meta->>'seconds')::numeric, (e.meta->>'consultSeconds')::numeric)) AS avg_seconds,
             coalesce(sum(e.units), 0) AS units, max(e.unit_type) AS unit_type, sum(e.cost_inr) AS cost_inr
      FROM usage_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE (e.at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${from}::date AND ${to}::date
        ${userId ? sql`AND e.user_id = ${userId}` : sql``}
      GROUP BY 1, 2, 3, 4
      ORDER BY 1 DESC, 3, 4`.execute(this.db);
    return rows.rows.map((r) => ({
      day: r.day,
      userId: r.user_id,
      username: r.username,
      eventType: r.event_type,
      count: Number(r.count),
      avgSeconds: r.avg_seconds === null ? null : Math.round(Number(r.avg_seconds)),
      units: Number(r.units),
      unitType: r.unit_type,
      costInr: r.cost_inr === null ? null : Number(r.cost_inr),
    }));
  }
}
