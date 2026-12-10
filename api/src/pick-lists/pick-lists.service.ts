import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  PICK_LIST_IDS,
  PICK_LIST_MAX,
  PICK_OWN_MAX,
  pickOptionProblem,
  type PickListCustom,
  type PickListId,
  type PickListUpdate,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { logger } from '../logging/logger';

function bad(message: string): never {
  throw new BadRequestException({ code: 'invalid_body', message });
}

/** A clock more than a day ahead is a wrong phone clock; it would win every later change. */
const MAX_CLOCK_AHEAD_MS = 24 * 3600 * 1000;

function labels(v: unknown, name: string, max: number): string[] {
  if (!Array.isArray(v)) bad(`${name} must be a list`);
  if (v.length > max) bad(`${name} can have at most ${max} entries`);
  const out: string[] = [];
  for (const x of v as unknown[]) {
    if (typeof x !== 'string') bad(`${name} must be text`);
    const problem = pickOptionProblem(x, out);
    if (problem) bad(`${name}: ${problem}`);
    out.push(x.trim());
  }
  return out;
}

export function parsePickListId(list: string): PickListId {
  if (!(PICK_LIST_IDS as readonly string[]).includes(list))
    bad(`list must be one of ${PICK_LIST_IDS.join(', ')}`);
  return list as PickListId;
}

export function parsePickListUpdate(body: unknown, now = Date.now()): PickListUpdate {
  const b = (body ?? {}) as Record<string, unknown>;
  const hidden = labels(b.hidden, 'hidden', PICK_LIST_MAX);
  const added = labels(b.added, 'added', PICK_OWN_MAX);
  const order = labels(b.order, 'order', PICK_LIST_MAX);
  const t = typeof b.updatedAt === 'string' ? Date.parse(b.updatedAt) : NaN;
  if (!Number.isFinite(t)) bad('updatedAt must be a time');
  return { hidden, added, order, updatedAt: new Date(Math.min(t, now + MAX_CLOCK_AHEAD_MS)).toISOString() };
}

/**
 * DIG-107: each doctor's own tap-to-add lists, per doctor and list. The newest change (by the
 * phone's clock) wins, so an edit made offline and sent later doesn't undo a newer one.
 */
@Injectable()
export class PickListsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(user: AuthUser): Promise<PickListCustom[]> {
    const rows = await this.db
      .selectFrom('doctor_pick_lists')
      .selectAll()
      .where('user_id', '=', user.id)
      .orderBy('list_id')
      .execute();
    return rows
      .filter((r) => (PICK_LIST_IDS as readonly string[]).includes(r.list_id))
      .map((r) => ({
        list: r.list_id as PickListId,
        hidden: r.hidden,
        added: r.added,
        order: r.order_labels,
        updatedAt: new Date(r.client_updated_at).toISOString(),
      }));
  }

  /** Saves the change unless a newer one is already stored; answers with what is stored. */
  async save(user: AuthUser, list: PickListId, u: PickListUpdate): Promise<PickListCustom> {
    const values = {
      hidden: u.hidden,
      added: u.added,
      order_labels: u.order,
      client_updated_at: u.updatedAt,
    };
    await this.db
      .insertInto('doctor_pick_lists')
      .values({ user_id: user.id, list_id: list, ...values })
      .onConflict((oc) =>
        oc
          .columns(['user_id', 'list_id'])
          .doUpdateSet({ ...values, updated_at: new Date() })
          .where('doctor_pick_lists.client_updated_at', '<=', new Date(u.updatedAt)),
      )
      .execute();
    const stored = (await this.list(user)).find((c) => c.list === list)!;
    logger.info(
      { list, hidden: u.hidden.length, added: u.added.length, kept: stored.updatedAt === u.updatedAt },
      'pick list saved',
    );
    return stored;
  }
}
