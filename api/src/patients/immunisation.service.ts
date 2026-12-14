import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { sql } from 'kysely';
import {
  currentRecords,
  DOSE_IDS,
  type ImmunisationCorrection,
  type ImmunisationInput,
  type ImmunisationRecord,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { assertUuid } from './patient-row';

/** Error messages name the bad path only, never the submitted value. */
function bad(path: string, problem: string): never {
  throw new BadRequestException({ code: 'invalid_body', message: `${path} ${problem}` });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isIso = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

function object(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) bad('body', 'must be a JSON object');
  return body as Record<string, unknown>;
}

function optText(b: Record<string, unknown>, key: string, max: number): string | null {
  const v = b[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') bad(key, 'must be text');
  if (v.trim().length > max) bad(key, `must be at most ${max} characters`);
  return v.trim() || null;
}

function givenOn(b: Record<string, unknown>, today: string): string {
  if (!isIso(b.givenOn)) bad('givenOn', 'must be an ISO date (YYYY-MM-DD)');
  if (b.givenOn > today) bad('givenOn', 'must not be in the future');
  return b.givenOn;
}

/** DIG-120: body of POST /patients/:id/immunisations and PUT …/:recordId. */
export function parseImmunisationInput(body: unknown, today: string): ImmunisationInput {
  const b = object(body);
  if (typeof b.doseId !== 'string' || !DOSE_IDS.has(b.doseId))
    bad('doseId', 'must be a dose in the schedule');
  if (b.elsewhere !== undefined && typeof b.elsewhere !== 'boolean')
    bad('elsewhere', 'must be true or false');
  if (b.source !== undefined && b.source !== 'typed' && b.source !== 'scanned') {
    bad('source', 'must be typed or scanned');
  }
  if (
    b.visitId !== undefined &&
    b.visitId !== null &&
    (typeof b.visitId !== 'string' || !UUID_RE.test(b.visitId))
  ) {
    bad('visitId', 'must be a UUID');
  }
  return {
    doseId: b.doseId,
    givenOn: givenOn(b, today),
    elsewhere: b.elsewhere === true,
    brand: optText(b, 'brand', 80),
    batch: optText(b, 'batch', 40),
    source: (b.source as 'typed' | 'scanned' | undefined) ?? 'typed',
    visitId: typeof b.visitId === 'string' ? b.visitId.toLowerCase() : null,
  };
}

/** DIG-120: body of POST /patients/:id/immunisations/:recordId/correct. */
export function parseImmunisationCorrection(body: unknown, today: string): ImmunisationCorrection {
  const b = object(body);
  const reason = optText(b, 'reason', 200);
  if (!reason) bad('reason', 'is needed');
  if (b.removed !== undefined && typeof b.removed !== 'boolean') bad('removed', 'must be true or false');
  const removed = b.removed === true;
  return {
    reason,
    removed,
    givenOn: removed ? undefined : givenOn(b, today),
    brand: optText(b, 'brand', 80),
    batch: optText(b, 'batch', 40),
  };
}

const COLS = [
  'immunisations.id',
  'immunisations.patient_id',
  'immunisations.dose_id',
  'immunisations.given_on',
  'immunisations.elsewhere',
  'immunisations.brand',
  'immunisations.batch',
  'immunisations.source',
  'immunisations.visit_id',
  'immunisations.replaces',
  'immunisations.reason',
  'immunisations.removed',
  'immunisations.recorded_by',
  'immunisations.created_at',
] as const;

type Row = {
  id: string;
  patient_id: string;
  dose_id: string;
  given_on: string;
  elsewhere: boolean;
  brand: string | null;
  batch: string | null;
  source: 'typed' | 'scanned';
  visit_id: string | null;
  replaces: string | null;
  reason: string | null;
  removed: boolean;
  recorded_by: string;
  created_at: Date;
  locked: boolean;
};

const toRecord = (r: Row): ImmunisationRecord => ({
  id: r.id,
  patientId: r.patient_id,
  doseId: r.dose_id,
  givenOn: r.given_on,
  elsewhere: r.elsewhere,
  brand: r.brand,
  batch: r.batch,
  source: r.source,
  visitId: r.visit_id,
  locked: r.locked,
  replaces: r.replaces,
  reason: r.reason,
  removed: r.removed,
  recordedBy: r.recorded_by,
  createdAt: r.created_at.toISOString(),
});

const locked = sql<boolean>`coalesce((SELECT v.status = 'signed' FROM visits v WHERE v.id = immunisations.visit_id), false)`;

/**
 * DIG-120: a child's vaccine doses. The app offers this to paediatrics; the API accepts any doctor
 * (like conditions). Every write is audited by the interceptor. A dose recorded in a visit is
 * read-only once the visit is signed (database trigger); a correction adds a row with a reason.
 */
@Injectable()
export class ImmunisationService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Every record, corrections included, oldest first. */
  async list(patientId: string): Promise<ImmunisationRecord[]> {
    assertUuid(patientId, 'Patient');
    const rows = await this.db
      .selectFrom('immunisations')
      .select([...COLS, locked.as('locked')])
      .where('immunisations.patient_id', '=', patientId)
      .orderBy('immunisations.created_at', 'asc')
      .execute();
    return rows.map(toRecord);
  }

  async record(user: AuthUser, patientId: string, input: ImmunisationInput): Promise<ImmunisationRecord> {
    await this.patient(patientId);
    if (currentRecords(await this.list(patientId)).has(input.doseId)) {
      throw new ConflictException({
        code: 'dose_recorded',
        message: 'This dose is already recorded; edit it',
      });
    }
    if (input.visitId) await this.draftVisit(patientId, input.visitId);
    const row = await this.db
      .insertInto('immunisations')
      .values({
        patient_id: patientId,
        dose_id: input.doseId,
        given_on: input.givenOn,
        elsewhere: input.elsewhere,
        brand: input.brand ?? null,
        batch: input.batch ?? null,
        source: input.source ?? 'typed',
        visit_id: input.visitId ?? null,
        recorded_by: user.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return this.one(patientId, row.id);
  }

  /** Change a record that is not locked (its visit is still a draft, or it has no visit). */
  async update(patientId: string, recordId: string, input: ImmunisationInput): Promise<ImmunisationRecord> {
    const current = await this.editable(patientId, recordId);
    if (current.doseId !== input.doseId) bad('doseId', 'must stay the same; remove the record instead');
    await this.db
      .updateTable('immunisations')
      .set({
        given_on: input.givenOn,
        elsewhere: input.elsewhere,
        brand: input.brand ?? null,
        batch: input.batch ?? null,
        source: input.source ?? current.source,
        updated_at: new Date(),
      })
      .where('id', '=', recordId)
      .execute();
    return this.one(patientId, recordId);
  }

  /** Delete a record that is not locked (recorded by mistake). */
  async remove(patientId: string, recordId: string): Promise<void> {
    await this.editable(patientId, recordId);
    await this.db.deleteFrom('immunisations').where('id', '=', recordId).execute();
  }

  /**
   * Correct a locked record: a new row replaces it, with the reason; the signed one is kept.
   * `removed` records that the dose was not given after all.
   */
  async correct(
    user: AuthUser,
    patientId: string,
    recordId: string,
    input: ImmunisationCorrection,
  ): Promise<ImmunisationRecord> {
    const all = await this.list(patientId);
    const old = all.find((r) => r.id === this.id(recordId));
    if (!old) throw new NotFoundException({ code: 'not_found', message: 'Immunisation record not found' });
    if (all.some((r) => r.replaces === old.id)) {
      throw new ConflictException({
        code: 'already_corrected',
        message: 'Correct the newest record instead',
      });
    }
    const row = await this.db
      .insertInto('immunisations')
      .values({
        patient_id: patientId,
        dose_id: old.doseId,
        given_on: input.givenOn ?? old.givenOn,
        elsewhere: old.elsewhere,
        brand: input.removed ? null : (input.brand ?? old.brand),
        batch: input.removed ? null : (input.batch ?? old.batch),
        replaces: old.id,
        reason: input.reason,
        removed: input.removed === true,
        recorded_by: user.id,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return this.one(patientId, row.id);
  }

  private async one(patientId: string, recordId: string): Promise<ImmunisationRecord> {
    const r = (await this.list(patientId)).find((x) => x.id === recordId);
    if (!r) throw new NotFoundException({ code: 'not_found', message: 'Immunisation record not found' });
    return r;
  }

  private async editable(patientId: string, recordId: string): Promise<ImmunisationRecord> {
    const all = await this.list(patientId);
    const r = all.find((x) => x.id === this.id(recordId));
    if (!r) throw new NotFoundException({ code: 'not_found', message: 'Immunisation record not found' });
    if (r.locked || r.replaces || all.some((x) => x.replaces === r.id)) {
      throw new ConflictException({
        code: 'immunisation_locked',
        message: 'Recorded in a signed visit or already corrected; add a correction instead',
      });
    }
    return r;
  }

  private async patient(patientId: string): Promise<void> {
    assertUuid(patientId, 'Patient');
    const p = await this.db
      .selectFrom('patients')
      .select('id')
      .where('id', '=', patientId)
      .executeTakeFirst();
    if (!p) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
  }

  private async draftVisit(patientId: string, visitId: string): Promise<void> {
    const v = await this.db
      .selectFrom('visits')
      .select('status')
      .where('id', '=', visitId)
      .where('patient_id', '=', patientId)
      .executeTakeFirst();
    if (!v) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
    if (v.status === 'signed') {
      throw new ConflictException({
        code: 'visit_signed',
        message: 'Visit is signed; record the dose without it',
      });
    }
  }

  private id(v: string): string {
    if (!UUID_RE.test(v))
      throw new NotFoundException({ code: 'not_found', message: 'Immunisation record not found' });
    return v.toLowerCase();
  }
}
