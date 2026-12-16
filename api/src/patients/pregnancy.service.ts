import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  addMonths,
  BREASTFEEDING_MONTHS,
  PREGNANCY_OUTCOMES,
  PREGNANCY_RISKS,
  pregnancyEdd,
  pregnancyOn,
  type Pregnancy,
  type PregnancyEndInput,
  type PregnancyInput,
  type PregnancyOutcome,
  type PregnancyRisk,
  type PregnancyState,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { istToday } from '../visits/visits.service';
import { assertUuid } from './patient-row';

/** Error messages name the bad path only, never the submitted value. */
function bad(path: string, problem: string): never {
  throw new BadRequestException({ code: 'invalid_body', message: `${path} ${problem}` });
}

const isIso = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

function object(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) bad('body', 'must be a JSON object');
  return body as Record<string, unknown>;
}

function count(b: Record<string, unknown>, key: string, min: number): number {
  const v = b[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > 20) {
    bad(key, `must be a whole number ${min}–20`);
  }
  return v;
}

function optDate(b: Record<string, unknown>, key: string): string | null {
  const v = b[key];
  if (v === undefined || v === null || v === '') return null;
  if (!isIso(v)) bad(key, 'must be an ISO date (YYYY-MM-DD)');
  return v;
}

/** DIG-125: body of POST and PUT /patients/:id/pregnancies. */
export function parsePregnancyInput(body: unknown, today: string): PregnancyInput {
  const b = object(body);
  const lmp = optDate(b, 'lmp');
  const scanEdd = optDate(b, 'scanEdd');
  if (!lmp && !scanEdd) bad('lmp', 'or scanEdd is needed');
  if (lmp && lmp > today) bad('lmp', 'must not be in the future');
  if (lmp && days(lmp, today) > 45 * 7) bad('lmp', 'must be within the last 45 weeks');
  if (scanEdd && (days(today, scanEdd) > 44 * 7 || days(scanEdd, today) > 6 * 7)) {
    bad('scanEdd', 'must be between 6 weeks ago and 44 weeks from today');
  }
  const flags = b.riskFlags ?? [];
  if (!Array.isArray(flags) || flags.length > PREGNANCY_RISKS.length) bad('riskFlags', 'must be a list');
  for (const f of flags) {
    if (typeof f !== 'string' || !(PREGNANCY_RISKS as readonly string[]).includes(f)) {
      bad('riskFlags', `must each be one of ${PREGNANCY_RISKS.join(', ')}`);
    }
  }
  const riskFlags = [...new Set(flags as PregnancyRisk[])];
  let riskOther: string | null = null;
  if (b.riskOther !== undefined && b.riskOther !== null) {
    if (typeof b.riskOther !== 'string') bad('riskOther', 'must be text');
    if (b.riskOther.trim().length > 200) bad('riskOther', 'must be at most 200 characters');
    riskOther = riskFlags.includes('Other') ? b.riskOther.trim() || null : null;
  }
  return {
    lmp,
    scanEdd,
    gravida: count(b, 'gravida', 1),
    para: count(b, 'para', 0),
    living: count(b, 'living', 0),
    abortions: count(b, 'abortions', 0),
    normalDeliveries: count(b, 'normalDeliveries', 0),
    caesareanDeliveries: count(b, 'caesareanDeliveries', 0),
    riskFlags,
    riskOther,
  };
}

/** DIG-125: body of POST /patients/:id/pregnancies/:pregnancyId/end. */
export function parsePregnancyEnd(body: unknown, today: string): PregnancyEndInput {
  const b = object(body);
  if (typeof b.outcome !== 'string' || !(PREGNANCY_OUTCOMES as readonly string[]).includes(b.outcome)) {
    bad('outcome', `must be one of ${PREGNANCY_OUTCOMES.join(', ')}`);
  }
  if (!isIso(b.endedOn)) bad('endedOn', 'must be an ISO date (YYYY-MM-DD)');
  if (b.endedOn > today) bad('endedOn', 'must not be in the future');
  return { outcome: b.outcome as PregnancyOutcome, endedOn: b.endedOn };
}

type Row = {
  id: string;
  patient_id: string;
  lmp: string | null;
  scan_edd: string | null;
  gravida: number;
  para: number;
  living: number;
  abortions: number;
  normal_deliveries: number;
  caesarean_deliveries: number;
  risk_flags: string[];
  risk_other: string | null;
  outcome: PregnancyOutcome | null;
  ended_on: string | null;
  breastfeeding_until: string | null;
};

const COLS = [
  'id',
  'patient_id',
  'lmp',
  'scan_edd',
  'gravida',
  'para',
  'living',
  'abortions',
  'normal_deliveries',
  'caesarean_deliveries',
  'risk_flags',
  'risk_other',
  'outcome',
  'ended_on',
  'breastfeeding_until',
] as const;

export function toPregnancy(r: Row): Pregnancy {
  const dates = { lmp: r.lmp, scanEdd: r.scan_edd };
  return {
    id: r.id,
    patientId: r.patient_id,
    ...dates,
    edd: pregnancyEdd(dates)!,
    gravida: r.gravida,
    para: r.para,
    living: r.living,
    abortions: r.abortions,
    normalDeliveries: r.normal_deliveries,
    caesareanDeliveries: r.caesarean_deliveries,
    riskFlags: r.risk_flags as PregnancyRisk[],
    riskOther: r.risk_other,
    outcome: r.outcome,
    endedOn: r.ended_on,
    breastfeedingUntil: r.breastfeeding_until,
  };
}

const columns = (input: PregnancyInput) => ({
  lmp: input.lmp,
  scan_edd: input.scanEdd,
  gravida: input.gravida,
  para: input.para,
  living: input.living,
  abortions: input.abortions,
  normal_deliveries: input.normalDeliveries,
  caesarean_deliveries: input.caesareanDeliveries,
  risk_flags: input.riskFlags,
  risk_other: input.riskOther,
});

/**
 * DIG-125: pregnancies. Any doctor's patient screen shows the status; the app offers recording
 * and editing to gynaecology only. Every write is audited by the interceptor.
 */
@Injectable()
export class PregnancyService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** All of the patient's pregnancies, newest first. */
  async list(patientId: string): Promise<Pregnancy[]> {
    const rows = await this.db
      .selectFrom('pregnancies')
      .select(COLS)
      .where('patient_id', '=', patientId)
      .orderBy('created_at', 'desc')
      .execute();
    return rows.map(toPregnancy);
  }

  /** Pregnant or breastfeeding on this date (today for the banner; the visit day for print). */
  async on(patientId: string, date: string): Promise<{ state: PregnancyState; pregnancy: Pregnancy } | null> {
    return pregnancyOn(await this.list(patientId), date);
  }

  async record(user: AuthUser, patientId: string, input: PregnancyInput): Promise<Pregnancy> {
    assertUuid(patientId, 'Patient');
    const p = await this.db
      .selectFrom('patients')
      .select('sex')
      .where('id', '=', patientId)
      .executeTakeFirst();
    if (!p) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
    if (p.sex !== 'F') {
      throw new ConflictException({
        code: 'not_female',
        message: 'A pregnancy can be recorded for female patients only',
      });
    }
    try {
      const row = await this.db
        .insertInto('pregnancies')
        .values({ patient_id: patientId, recorded_by: user.id, ...columns(input) })
        .returning(COLS)
        .executeTakeFirstOrThrow();
      return toPregnancy(row);
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException({
          code: 'pregnancy_ongoing',
          message: 'Patient already has an ongoing pregnancy; edit or end it',
        });
      }
      throw err;
    }
  }

  async update(patientId: string, pregnancyId: string, input: PregnancyInput): Promise<Pregnancy> {
    const row = await this.db
      .updateTable('pregnancies')
      .set({ ...columns(input), updated_at: new Date() })
      .where('id', '=', this.id(pregnancyId))
      .where('patient_id', '=', this.id(patientId, 'Patient'))
      .where('outcome', 'is', null)
      .returning(COLS)
      .executeTakeFirst();
    if (!row) throw this.noOngoing();
    return toPregnancy(row);
  }

  /** Ends with an outcome; a delivery starts 6 months of breastfeeding by default. */
  async end(patientId: string, pregnancyId: string, input: PregnancyEndInput): Promise<Pregnancy> {
    const row = await this.db
      .updateTable('pregnancies')
      .set({
        outcome: input.outcome,
        ended_on: input.endedOn,
        breastfeeding_until:
          input.outcome === 'delivered' ? addMonths(input.endedOn, BREASTFEEDING_MONTHS) : null,
        updated_at: new Date(),
      })
      .where('id', '=', this.id(pregnancyId))
      .where('patient_id', '=', this.id(patientId, 'Patient'))
      .where('outcome', 'is', null)
      .returning(COLS)
      .executeTakeFirst();
    if (!row) throw this.noOngoing();
    return toPregnancy(row);
  }

  /** The doctor ends breastfeeding sooner: it stops from today. */
  async stopBreastfeeding(patientId: string, pregnancyId: string, now = new Date()): Promise<Pregnancy> {
    const today = istToday(now);
    const row = await this.db
      .updateTable('pregnancies')
      .set({ breastfeeding_until: today, updated_at: new Date() })
      .where('id', '=', this.id(pregnancyId))
      .where('patient_id', '=', this.id(patientId, 'Patient'))
      .where('outcome', '=', 'delivered')
      .where('breastfeeding_until', '>', today)
      .returning(COLS)
      .executeTakeFirst();
    if (!row) throw new NotFoundException({ code: 'not_found', message: 'Patient is not breastfeeding' });
    return toPregnancy(row);
  }

  private id(v: string, what = 'Pregnancy'): string {
    assertUuid(v, what);
    return v;
  }

  private noOngoing() {
    return new NotFoundException({ code: 'not_found', message: 'No ongoing pregnancy' });
  }
}
