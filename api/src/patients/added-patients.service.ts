import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { AddedPatient, QueueStatus } from '@swasthyaiq/shared';
import type { NewPatient } from './added-patient-input';
import { sql } from 'kysely';
import type { AuthUser } from '../auth/auth.decorators';
import { isSameIstDay, istMidnight, nextFreeSlot } from '../clinic/queue-schedule';
import { DB, type Db } from '../db/database';
import { assertUuid, PATIENT_COLS, toPatient, type PatientRow } from './patient-row';

const DEFAULT_REASON = 'Consult';
const TOKEN_TRIES = 3;

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === '23505';
}

/**
 * DIG-106: sample patients a doctor adds in the app (fictitious or altered name and age), and
 * booking them into today's queue. They carry `added_by`, so the seed, "Reset queue" and the
 * 2 am job leave them alone, and "Clear test visits" keeps them (only their visits go).
 */
@Injectable()
export class AddedPatientsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Adds the patient with the next free N token; the adding doctor becomes their doctor. */
  async add(user: AuthUser, input: NewPatient): Promise<AddedPatient> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const id = await this.db.transaction().execute(async (trx) => {
          const last = await trx
            .selectFrom('patients')
            .select(sql<number>`coalesce(max(substring(token from 2)::int), 0)`.as('n'))
            .where('token', '~', '^N[0-9]+$')
            .executeTakeFirstOrThrow();
          const row = await trx
            .insertInto('patients')
            .values({
              token: `N${Number(last.n) + 1}`,
              full_name: input.fullName,
              age_years: input.ageYears,
              date_of_birth: input.dateOfBirth,
              sex: input.sex,
              phone: input.phone,
              primary_doctor_id: user.id,
              added_by: user.id,
              is_seed: false,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          return row.id;
        });
        return this.one(user, id);
      } catch (err) {
        // Two doctors adding at the same moment can pick the same token; try the next one.
        if (isUniqueViolation(err) && attempt < TOKEN_TRIES) continue;
        throw err;
      }
    }
  }

  /**
   * The doctor's own added patients, newest first, matching the name or phone digits when `q` is
   * given, each with today's booking if any.
   */
  async list(user: AuthUser, q: string): Promise<AddedPatient[]> {
    const term = q.trim();
    let query = this.base(user).where('patients.added_by', '=', user.id);
    if (term) {
      const digits = term.replace(/\D/g, '');
      query = query.where((eb) =>
        eb.or([
          eb(eb.fn('lower', ['patients.full_name']), 'like', `%${term.toLowerCase()}%`),
          ...(digits.length >= 3 ? [eb('patients.phone', 'like', `%${digits}%`)] : []),
          eb(eb.fn('lower', ['patients.token']), '=', term.toLowerCase()),
        ]),
      );
    }
    const rows = await query.orderBy('patients.created_at', 'desc').limit(50).execute();
    const now = new Date();
    return rows.map((r) => this.toAdded(r, now));
  }

  /**
   * Books an added patient into today's queue with this doctor: at the time given (today, IST)
   * or the next free 15-minute slot, as Waiting when they have arrived, otherwise Not arrived.
   */
  async book(
    user: AuthUser,
    patientId: string,
    input: { appointmentAt: Date | null; reason: string | null; arrived: boolean },
  ): Promise<AddedPatient> {
    assertUuid(patientId, 'Patient');
    const now = new Date();
    if (input.appointmentAt && !isSameIstDay(input.appointmentAt, now)) {
      throw new BadRequestException({ code: 'invalid_body', message: 'appointmentAt must be today (IST)' });
    }
    const p = await this.base(user).where('patients.id', '=', patientId).executeTakeFirst();
    if (!p) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
    if (p.added_by === null) {
      throw new ConflictException({
        code: 'not_added',
        message: 'Only patients added in the app can be booked here',
      });
    }
    if (p.primary_doctor_id !== user.id) {
      throw new ForbiddenException({
        code: 'not_your_patient',
        message: 'This patient is booked with another doctor',
      });
    }
    if (p.q_appointment_at && isSameIstDay(p.q_appointment_at, now)) {
      throw new ConflictException({ code: 'already_booked', message: 'Already in today’s queue' });
    }

    let at = input.appointmentAt;
    if (!at) {
      const taken = await this.db
        .selectFrom('queue_entries')
        .innerJoin('patients', 'patients.id', 'queue_entries.patient_id')
        .select('queue_entries.appointment_at')
        .where('patients.primary_doctor_id', '=', user.id)
        .where('queue_entries.appointment_at', '>=', istMidnight(now))
        .execute();
      at = nextFreeSlot(
        taken.map((t) => t.appointment_at),
        now,
      );
    }
    const values = {
      reason: input.reason ?? DEFAULT_REASON,
      status: input.arrived ? ('waiting' as const) : ('not_arrived' as const),
      in_consult_with: null,
      appointment_at: at,
      checked_in_at: input.arrived ? now : null,
      status_changed_at: now,
    };
    await this.db
      .insertInto('queue_entries')
      .values({ patient_id: patientId, ...values })
      .onConflict((oc) => oc.column('patient_id').doUpdateSet(values))
      .execute();
    return this.one(user, patientId);
  }

  private async one(user: AuthUser, patientId: string): Promise<AddedPatient> {
    const r = await this.base(user).where('patients.id', '=', patientId).executeTakeFirst();
    if (!r)
      throw new InternalServerErrorException({ code: 'internal', message: 'Patient not found after saving' });
    return this.toAdded(r, new Date());
  }

  /** Patients this user may see (reviewer and clinic never see each other's), with any queue row. */
  private base(user: AuthUser) {
    return this.db
      .selectFrom('patients')
      .innerJoin('users as primary_doctor', 'primary_doctor.id', 'patients.primary_doctor_id')
      .leftJoin('queue_entries', 'queue_entries.patient_id', 'patients.id')
      .select([
        ...PATIENT_COLS,
        'patients.added_by',
        'patients.created_at',
        'queue_entries.status as q_status',
        'queue_entries.appointment_at as q_appointment_at',
      ])
      .where(
        'primary_doctor.is_reviewer',
        '=',
        sql<boolean>`(SELECT is_reviewer FROM users WHERE id = ${user.id})`,
      );
  }

  private toAdded(
    r: PatientRow & {
      created_at: Date;
      q_status: QueueStatus | null;
      q_appointment_at: Date | null;
    },
    now: Date,
  ): AddedPatient {
    const today =
      r.q_status && r.q_appointment_at && isSameIstDay(r.q_appointment_at, now)
        ? { status: r.q_status, appointmentAt: r.q_appointment_at.toISOString() }
        : null;
    return { patient: toPatient(r), addedAt: r.created_at.toISOString(), today };
  }
}
