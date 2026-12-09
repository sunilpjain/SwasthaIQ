import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { COST_RATE_IDS, COST_RATE_MAX, type CostRate, type CostRateId } from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import type { Rates } from './cost-pricing';

function bad(message: string): never {
  throw new BadRequestException({ code: 'invalid_body', message });
}

/** DIG-77: the rate table the admin edits (migration 025 holds the starting prices). */
@Injectable()
export class CostRatesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(): Promise<CostRate[]> {
    const rows = await this.db
      .selectFrom('cost_rates as r')
      .leftJoin('users as u', 'u.id', 'r.updated_by')
      .select(['r.id', 'r.label', 'r.per', 'r.currency', 'r.price', 'r.updated_at', 'u.username'])
      .orderBy('r.sort')
      .execute();
    return rows
      .filter((r) => (COST_RATE_IDS as readonly string[]).includes(r.id))
      .map((r) => ({
        id: r.id as CostRateId,
        label: r.label,
        per: r.per,
        currency: r.currency,
        price: Number(r.price),
        updatedAt: new Date(r.updated_at).toISOString(),
        updatedBy: r.username,
      }));
  }

  /** Prices by id; a missing row counts as 0 so the view still loads. */
  async rates(): Promise<Rates> {
    const rows = await this.list();
    const out = Object.fromEntries(COST_RATE_IDS.map((id) => [id, 0])) as Rates;
    for (const r of rows) out[r.id] = r.price;
    return out;
  }

  async update(admin: AuthUser, body: unknown): Promise<CostRate[]> {
    const rates = (body as { rates?: unknown } | null)?.rates;
    if (!Array.isArray(rates) || rates.length === 0 || rates.length > COST_RATE_IDS.length)
      bad('rates must be a list of { id, price }');
    const seen = new Set<string>();
    const changes: { id: CostRateId; price: number }[] = [];
    for (const r of rates as unknown[]) {
      const { id, price } = (r ?? {}) as { id?: unknown; price?: unknown };
      if (typeof id !== 'string' || !(COST_RATE_IDS as readonly string[]).includes(id))
        bad(`id must be one of ${COST_RATE_IDS.join(', ')}`);
      if (seen.has(id)) bad(`${id} appears twice`);
      seen.add(id);
      if (typeof price !== 'number' || !Number.isFinite(price) || price < 0 || price > COST_RATE_MAX)
        bad(`price for ${id} must be a number from 0 to ${COST_RATE_MAX}`);
      if (id === 'usd_inr' && price === 0) bad('the dollar rate cannot be 0');
      changes.push({ id: id as CostRateId, price: Math.round(price * 10_000) / 10_000 });
    }
    await this.db.transaction().execute(async (trx) => {
      for (const c of changes) {
        await trx
          .updateTable('cost_rates')
          .set({ price: c.price, updated_by: admin.id, updated_at: new Date() })
          .where('id', '=', c.id)
          .execute();
      }
    });
    return this.list();
  }
}
