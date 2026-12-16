import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BODY_SIDES,
  planTitle,
  RECOVERY_TEMPLATE_IDS,
  RECOVERY_TEMPLATES,
  recoveryProgress,
  tidyRom,
  type BodySide,
  type RecoveryPlan,
  type RecoveryPlanInput,
  type RecoveryProgress,
  type RecoveryTemplateId,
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
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** DIG-124: body of POST /patients/:id/recovery-plans. */
export function parseRecoveryPlanInput(body: unknown, today: string): RecoveryPlanInput {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) bad('body', 'must be a JSON object');
  const b = body as Record<string, unknown>;
  if (typeof b.template !== 'string' || !(RECOVERY_TEMPLATE_IDS as readonly string[]).includes(b.template)) {
    bad('template', `must be one of ${RECOVERY_TEMPLATE_IDS.join(', ')}`);
  }
  let side: BodySide | null = null;
  if (b.side !== undefined && b.side !== null) {
    if (typeof b.side !== 'string' || !(BODY_SIDES as readonly string[]).includes(b.side)) {
      bad('side', `must be one of ${BODY_SIDES.join(', ')}`);
    }
    side = b.side as BodySide;
  }
  if (!isIso(b.startDate)) bad('startDate', 'must be an ISO date (YYYY-MM-DD)');
  if (b.startDate > today) bad('startDate', 'must not be in the future');
  let title: string | undefined;
  if (b.title !== undefined && b.title !== null) {
    if (typeof b.title !== 'string') bad('title', 'must be text');
    title = b.title.trim();
    if (title.length > 80) bad('title', 'must be at most 80 characters');
  }
  if (b.template === 'other' && !title) bad('title', 'is needed for "other"');
  return {
    template: b.template as RecoveryTemplateId,
    side,
    startDate: b.startDate,
    ...(title ? { title } : {}),
  };
}

type PlanRow = {
  id: string;
  patient_id: string;
  doctor_id: string;
  template: RecoveryTemplateId;
  title: string;
  side: BodySide | null;
  start_date: string;
  milestones: RecoveryPlan['milestones'];
  closed_on: string | null;
};

const toPlan = (r: PlanRow): RecoveryPlan => ({
  id: r.id,
  patientId: r.patient_id,
  doctorId: r.doctor_id,
  template: r.template,
  title: r.title,
  side: r.side,
  startDate: r.start_date,
  milestones: r.milestones,
  closedOn: r.closed_on,
});

const PLAN_COLS = [
  'id',
  'patient_id',
  'doctor_id',
  'template',
  'title',
  'side',
  'start_date',
  'milestones',
  'closed_on',
] as const;

/**
 * DIG-124: recovery plans after surgery or injury. The plan is the patient's; what is reached at
 * each visit comes from signed visits' consult fields (section 'recovery'), tied to the plan by
 * the visit's "recovery.plan" field. Either doctor may start or close one, like conditions.
 */
@Injectable()
export class RecoveryService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** The open plan with progress, or null. */
  async progress(patientId: string, now = new Date()): Promise<RecoveryProgress | null> {
    const row = await this.db
      .selectFrom('recovery_plans')
      .select(PLAN_COLS)
      .where('patient_id', '=', patientId)
      .where('closed_on', 'is', null)
      .executeTakeFirst();
    return row ? this.progressOf(toPlan(row), istToday(now)) : null;
  }

  async start(user: AuthUser, patientId: string, input: RecoveryPlanInput): Promise<RecoveryProgress> {
    assertUuid(patientId, 'Patient');
    const p = await this.db
      .selectFrom('patients')
      .select('id')
      .where('id', '=', patientId)
      .executeTakeFirst();
    if (!p) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
    try {
      const row = await this.db
        .insertInto('recovery_plans')
        .values({
          patient_id: patientId,
          doctor_id: user.id,
          template: input.template,
          title: planTitle(input.template, input.side ?? null, input.title),
          side: input.side ?? null,
          start_date: input.startDate,
          milestones: JSON.stringify(RECOVERY_TEMPLATES[input.template].milestones),
        })
        .returning(PLAN_COLS)
        .executeTakeFirstOrThrow();
      return this.progressOf(toPlan(row), istToday(new Date()));
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException({
          code: 'recovery_plan_open',
          message: 'Patient already has an open recovery plan; close it first',
        });
      }
      throw err;
    }
  }

  async close(patientId: string, planId: string): Promise<RecoveryPlan> {
    assertUuid(patientId, 'Patient');
    assertUuid(planId, 'Recovery plan');
    const row = await this.db
      .updateTable('recovery_plans')
      .set({ closed_on: istToday(new Date()) })
      .where('id', '=', planId)
      .where('patient_id', '=', patientId)
      .where('closed_on', 'is', null)
      .returning(PLAN_COLS)
      .executeTakeFirst();
    if (!row) throw new NotFoundException({ code: 'not_found', message: 'No open recovery plan' });
    return toPlan(row);
  }

  /** Reached dates (earliest) and the latest ROM and weight-bearing from signed visits on this plan. */
  private async progressOf(plan: RecoveryPlan, today: string): Promise<RecoveryProgress> {
    const rows = await this.db
      .selectFrom('consult_fields')
      .innerJoin('visits', 'visits.id', 'consult_fields.visit_id')
      .select(['visits.visit_date', 'consult_fields.key', 'consult_fields.value'])
      .where('visits.patient_id', '=', plan.patientId)
      .where('visits.status', '=', 'signed')
      .where('consult_fields.section', '=', 'recovery')
      .where('consult_fields.value', '!=', '')
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('consult_fields as p')
            .select('p.id')
            .whereRef('p.visit_id', '=', 'visits.id')
            .where('p.section', '=', 'recovery')
            .where('p.key', '=', 'plan')
            .where('p.value', '=', plan.id),
        ),
      )
      .orderBy('visits.visit_date', 'asc')
      .orderBy('visits.signed_at', 'asc')
      .execute();
    const reached: Record<string, string> = {};
    let rom: string | null = null;
    let weightBearing: string | null = null;
    for (const r of rows) {
      const ms = /^ms_(.+)$/.exec(r.key)?.[1];
      if (ms) {
        const on = isIso(r.value.trim()) ? r.value.trim() : r.visit_date;
        if (!reached[ms] || on < reached[ms]!) reached[ms] = on;
      } else if (r.key === 'rom') rom = tidyRom(r.value);
      else if (r.key === 'weight_bearing') weightBearing = r.value.trim();
    }
    return recoveryProgress(plan, reached, { rom, weightBearing }, today);
  }
}
