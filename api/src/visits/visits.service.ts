import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  ConsultField,
  Diagnosis,
  DiagnosisFavourite,
  InvestigationOrder,
  RecordedDiagnosis,
  LabReport,
  RxLineInput,
  RxOverride,
  SignInput,
  RxLine,
  SignProblem,
  VisitAmendment,
  VisitAmendmentInput,
  VisitDetail,
  VisitDraftInput,
} from '@swasthyaiq/shared';
import { sql, type Transaction } from 'kysely';
import type { AuthUser } from '../auth/auth.decorators';
import { notYourPatient } from '../clinic/clinic.service';
import { IST_OFFSET_MS } from '../clinic/queue-schedule';
import { DB, type Db } from '../db/database';
import type { JobQueue } from '../jobs/job-queue';
import { JOBS } from '../jobs/tokens';
import { logger } from '../logging/logger';
import { UsageService, type UsageMeta } from '../usage/usage.service';
import type { Database } from '../db/schema';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(id: string, what: string): void {
  if (!UUID_RE.test(id)) throw new NotFoundException({ code: 'not_found', message: `${what} not found` });
}

/** Today's date in IST as YYYY-MM-DD. */
export function istToday(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Device clocks can run ahead; an edit is never treated as newer than the moment it reached us. */
export function clampToNow(clientTime: string, now: Date): Date {
  const t = new Date(clientTime);
  return t.getTime() > now.getTime() ? now : t;
}

/** The signed note is version 1; each amendment adds one. */
export const currentVersion = sql<number>`coalesce((SELECT max(a.version) FROM visit_amendments a WHERE a.visit_id = visits.id), visits.version)`;

interface AmendmentChanges {
  fields?: VisitAmendmentInput['fields'];
  diagnoses?: Diagnosis[];
  investigations?: InvestigationOrder[];
  rxLines?: RxLineInput[];
  followUp?: string | null;
}

/** DIG-97: no reason is needed for an edit made on the day the visit was signed (IST). */
export const SAME_DAY_REASON = 'Same-day edit';

export function isSameDayEdit(signedAt: Date | null, now: Date): boolean {
  return signedAt !== null && istToday(signedAt) === istToday(now);
}

/**
 * The latest version's Primary diagnosis: from the newest amendment that changed the diagnoses,
 * else from the visit row. Used by the visit lists, so everyone sees the latest version (DIG-97).
 */
const latestPrimary = sql`(
  SELECT e.d FROM visit_amendments a,
    jsonb_array_elements(a.changes->'diagnoses') WITH ORDINALITY AS e(d, n)
  WHERE a.visit_id = visits.id AND a.changes ? 'diagnoses'
  ORDER BY a.version DESC, (e.d->>'role' = 'primary') DESC, e.n
  LIMIT 1)`;
export const currentDiagnosis = sql<string | null>`coalesce(${latestPrimary}->>'label', visits.diagnosis)`;
export const currentDiagnosisCode = sql<
  string | null
>`CASE WHEN ${latestPrimary} IS NULL THEN visits.icd10_code ELSE ${latestPrimary}->>'icd10Code' END`;
/** When the latest amendment was saved; null for an unedited visit. */
export const editedAt = sql<Date | null>`(SELECT max(a.created_at) FROM visit_amendments a WHERE a.visit_id = visits.id)`;

export type Trx = Transaction<Database>;

/** Postgres raised by the signed-visit triggers (another request signed in between). */
function isSignedGuard(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  return e.code === '23514' && /read-only/.test(e.message ?? '');
}

const signedConflict = () =>
  new ConflictException({ code: 'visit_signed', message: 'Visit is signed; add an amendment instead' });

@Injectable()
export class VisitsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(JOBS) private readonly jobs: JobQueue,
    private readonly usage: UsageService,
  ) {}

  /**
   * DIG-72: after a sign or an edit, queue the A4 summary of that version. A failed send is
   * logged, not fatal: the PDF is rendered on first request instead.
   */
  private async withSummaryJob(v: VisitDetail): Promise<VisitDetail> {
    if (v.status === 'signed') {
      await this.jobs
        .send({ type: 'render-summary', visitId: v.id, version: v.version })
        .catch((err: unknown) =>
          logger.warn({ visitId: v.id, err: (err as Error).message }, 'summary job not queued'),
        );
    }
    return v;
  }

  /**
   * Creates or updates the doctor's draft. Idempotent: the app picks the visit id, and every
   * field carries the device time of its edit, so replaying an offline queue in any order
   * ends in the same note.
   */
  async saveDraft(
    user: AuthUser,
    visitId: string,
    input: VisitDraftInput,
    now = new Date(),
  ): Promise<VisitDetail> {
    assertUuid(visitId, 'Visit');
    try {
      await this.db.transaction().execute(async (trx) => {
        const patient = await trx
          .selectFrom('patients')
          .select(['id', 'primary_doctor_id'])
          .where('id', '=', input.patientId)
          .executeTakeFirst();
        if (!patient) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
        // DIG-96: only the patient's own doctor writes their consult notes.
        if (patient.primary_doctor_id !== user.id) throw notYourPatient();

        await trx
          .insertInto('visits')
          .values({
            id: visitId,
            patient_id: input.patientId,
            doctor_id: user.id,
            visit_date: istToday(now),
            diagnosis: null,
            icd10_code: null,
            follow_up: null,
            signed_at: null,
          })
          .onConflict((oc) => oc.column('id').doNothing())
          .execute();
        const v = await this.lockVisit(trx, visitId);
        if (v.doctor_id !== user.id) throw this.notYours();
        if (v.patient_id !== input.patientId) {
          throw new ConflictException({
            code: 'patient_mismatch',
            message: 'Visit belongs to another patient',
          });
        }
        if (v.status === 'signed') throw signedConflict();

        for (const f of input.fields ?? []) {
          const at = clampToNow(f.clientUpdatedAt, now);
          await trx
            .insertInto('consult_fields')
            .values({
              visit_id: visitId,
              section: f.section,
              key: f.key,
              value: f.value,
              source: f.source,
              confirmed: f.confirmed,
              confidence: null,
              original_language: null,
              original_transcript: null,
              client_updated_at: at,
            })
            .onConflict((oc) =>
              oc
                .columns(['visit_id', 'section', 'key'])
                .doUpdateSet({
                  value: (eb) => eb.ref('excluded.value'),
                  source: (eb) => eb.ref('excluded.source'),
                  confirmed: (eb) => eb.ref('excluded.confirmed'),
                  client_updated_at: (eb) => eb.ref('excluded.client_updated_at'),
                  updated_at: sql<Date>`now()`,
                })
                .where((eb) =>
                  eb.or([
                    eb('consult_fields.client_updated_at', 'is', null),
                    eb('consult_fields.client_updated_at', '<=', at),
                  ]),
                ),
            )
            .execute();
        }

        await this.writeLists(trx, visitId, input, now, v);
      });
    } catch (err) {
      if (isSignedGuard(err)) throw signedConflict();
      throw err;
    }
    return this.detail(visitId);
  }

  /**
   * Signs the draft: checks it is complete, locks it (the triggers keep it read-only from now on)
   * and sets the patient's queue entry to Done, all in one transaction. Signing a visit that is
   * already signed returns it unchanged, so a retried call from the offline queue is safe.
   */
  async sign(user: AuthUser, visitId: string, input: SignInput = {}): Promise<VisitDetail> {
    assertUuid(visitId, 'Visit');
    let metrics: UsageMeta | null = null;
    await this.db.transaction().execute(async (trx) => {
      const v = await this.lockVisit(trx, visitId);
      if (v.doctor_id !== user.id) throw this.notYours();
      if (v.status === 'signed') return;

      const diagnoses = await trx
        .selectFrom('visit_diagnoses')
        .select(['kind', 'icd10_code', 'label', 'role'])
        .where('visit_id', '=', visitId)
        .orderBy('position')
        .execute();
      const unconfirmed = await trx
        .selectFrom('consult_fields')
        .select(['section', 'key'])
        .where('visit_id', '=', visitId)
        .where('confirmed', '=', false)
        .where('source', '!=', 'typed')
        .orderBy('section')
        .orderBy('key')
        .execute();
      // DIG-71: an eye medicine needs OD / OS / OU; this is a required field, not a warning.
      const noEye = await trx
        .selectFrom('rx_lines')
        .innerJoin('prescriptions', 'prescriptions.id', 'rx_lines.prescription_id')
        .select('rx_lines.id')
        .where('prescriptions.visit_id', '=', visitId)
        .where('rx_lines.route', '=', 'eye')
        .where('rx_lines.eye', 'is', null)
        .orderBy('rx_lines.position')
        .execute();
      // DIG-55: dictated or scanned values still waiting for Accept / Edit / Reject.
      const pending = await trx
        .selectFrom('field_proposals')
        .select('id')
        .where('visit_id', '=', visitId)
        .where('status', '=', 'pending')
        .execute();
      const problems: SignProblem[] = [];
      if (diagnoses.length === 0) problems.push({ code: 'no_diagnosis' });
      if (pending.length) problems.push({ code: 'proposals_pending', count: pending.length });
      if (noEye.length) problems.push({ code: 'rx_eye_missing', rxLines: noEye.map((l) => l.id) });
      if (unconfirmed.length) {
        problems.push({
          code: 'unconfirmed_fields',
          fields: unconfirmed.map((f) => `${f.section}.${f.key}`),
        });
      }
      if (problems.length) {
        throw new UnprocessableEntityException({
          code: 'sign_blocked',
          message: 'Visit cannot be signed yet',
          problems,
        });
      }

      await this.logOverrides(trx, user, visitId, input.overrides);

      // DIG-42: how long the consult took, and how the note was captured (counts only).
      metrics = await this.signMetrics(trx, user, visitId, v.patient_id, diagnoses.length);

      // The visit list shows the Primary diagnosis (the first one if none is marked).
      const primary = diagnoses.find((d) => d.role === 'primary') ?? diagnoses[0]!;
      await trx
        .updateTable('visits')
        .set({
          status: 'signed',
          signed_at: new Date(),
          diagnosis: primary.label,
          icd10_code: primary.icd10_code,
        })
        .where('id', '=', visitId)
        .execute();
      await trx
        .updateTable('queue_entries')
        .set({
          status: 'done',
          in_consult_with: null,
          status_changed_at: new Date(),
          checked_in_at: sql<Date>`coalesce(checked_in_at, now())`,
        })
        .where('patient_id', '=', v.patient_id)
        .execute();
    });
    if (metrics) await this.usage.record(user.id, 'visit.signed', metrics);
    return this.withSummaryJob(await this.detail(visitId));
  }

  /** DIG-42: durations and capture counts for the sign event. Ids and numbers only. */
  private async signMetrics(
    trx: Trx,
    user: AuthUser,
    visitId: string,
    patientId: string,
    diagnoses: number,
  ): Promise<UsageMeta> {
    const now = Date.now();
    const [visit, queue, sources, rx] = await Promise.all([
      trx.selectFrom('visits').select('created_at').where('id', '=', visitId).executeTakeFirstOrThrow(),
      trx
        .selectFrom('queue_entries')
        .select(['status', 'in_consult_with', 'status_changed_at'])
        .where('patient_id', '=', patientId)
        .executeTakeFirst(),
      trx
        .selectFrom('consult_fields')
        .select(['source', (eb) => eb.fn.countAll<string>().as('n')])
        .where('visit_id', '=', visitId)
        .where('value', '!=', '')
        .groupBy('source')
        .execute(),
      trx
        .selectFrom('rx_lines')
        .innerJoin('prescriptions', 'prescriptions.id', 'rx_lines.prescription_id')
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .where('prescriptions.visit_id', '=', visitId)
        .executeTakeFirst(),
    ]);
    const secs = (d: Date) => Math.max(0, Math.round((now - d.getTime()) / 1000));
    const fieldsBySource: Record<string, number> = { typed: 0, dictated: 0, scanned: 0 };
    for (const s of sources) fieldsBySource[s.source] = Number(s.n);
    return {
      visitId,
      // From "Start consult" (queue In consult with this doctor) to sign; null when not queued.
      consultSeconds:
        queue?.status === 'in_consult' && queue.in_consult_with === user.id
          ? secs(queue.status_changed_at)
          : null,
      draftSeconds: secs(visit.created_at),
      fieldsBySource,
      rxLines: Number(rx?.n ?? 0),
      diagnoses,
    };
  }

  /**
   * Adds a dated amendment to a signed visit. The signed note is kept as it was; the amendment
   * records what changed and why. The app picks the amendment id, so a retry is idempotent.
   */
  async amend(user: AuthUser, visitId: string, input: VisitAmendmentInput): Promise<VisitDetail> {
    assertUuid(visitId, 'Visit');
    await this.db.transaction().execute(async (trx) => {
      const v = await this.lockVisit(trx, visitId);
      if (v.doctor_id !== user.id) throw this.notYours();
      if (v.status !== 'signed') {
        throw new ConflictException({
          code: 'visit_not_signed',
          message: 'Edit the draft instead of amending it',
        });
      }
      const existing = await trx
        .selectFrom('visit_amendments')
        .select('visit_id')
        .where('id', '=', input.id)
        .executeTakeFirst();
      if (existing) {
        if (existing.visit_id !== visitId) {
          throw new ConflictException({ code: 'amendment_id_taken', message: 'Amendment id already used' });
        }
        return;
      }
      const last = await trx
        .selectFrom('visit_amendments')
        .select((eb) => eb.fn.max('version').as('max'))
        .where('visit_id', '=', visitId)
        .executeTakeFirst();
      const noEye = (input.rxLines ?? []).filter((l) => l.route === 'eye' && !l.eye);
      if (noEye.length) {
        throw new UnprocessableEntityException({
          code: 'sign_blocked',
          message: 'Choose the eye for every eye medicine',
          problems: [{ code: 'rx_eye_missing', rxLines: noEye.map((l) => l.id) }],
        });
      }
      const reason = input.reason ?? (isSameDayEdit(v.signed_at, new Date()) ? SAME_DAY_REASON : null);
      if (!reason) {
        throw new UnprocessableEntityException({
          code: 'reason_required',
          message: 'The visit was signed on an earlier day; give a reason for the change',
        });
      }
      const changes: AmendmentChanges = {};
      if (input.fields?.length) changes.fields = input.fields;
      if (input.diagnoses) changes.diagnoses = input.diagnoses;
      if (input.investigations) changes.investigations = input.investigations;
      if (input.rxLines) changes.rxLines = input.rxLines;
      if (input.followUp !== undefined) changes.followUp = input.followUp;
      await trx
        .insertInto('visit_amendments')
        .values({
          id: input.id,
          visit_id: visitId,
          version: (last?.max ?? v.version) + 1,
          amended_by: user.id,
          reason,
          changes: JSON.stringify(changes),
        })
        .execute();
      await this.logOverrides(trx, user, visitId, input.overrides);
    });
    const edited = await this.withSummaryJob(await this.detail(visitId));
    await this.usage.record(user.id, 'visit.amended', { visitId, version: edited.version });
    return edited;
  }

  /**
   * The doctor's most-used coded diagnoses across their own visits (seed visits included, which
   * keep their one diagnosis on the visit row), most used first, then most recent.
   */
  async favourites(user: AuthUser, limit = 15): Promise<DiagnosisFavourite[]> {
    const rows = await sql<{ code: string; label: string; uses: string }>`
      SELECT code, min(label) AS label, count(*) AS uses
      FROM (
        SELECT d.icd10_code AS code, d.label, v.visit_date
        FROM visit_diagnoses d JOIN visits v ON v.id = d.visit_id
        WHERE v.doctor_id = ${user.id} AND d.kind = 'icd10'
        UNION ALL
        SELECT v.icd10_code, v.diagnosis, v.visit_date
        FROM visits v
        WHERE v.doctor_id = ${user.id} AND v.icd10_code IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM visit_diagnoses d WHERE d.visit_id = v.id)
      ) t
      GROUP BY code
      ORDER BY count(*) DESC, max(visit_date) DESC, code
      LIMIT ${limit}`.execute(this.db);
    return rows.rows.map((r) => ({ icd10Code: r.code, label: r.label, uses: Number(r.uses) }));
  }

  /** The latest version, or (DIG-49) the visit as it stood at version `upTo`. */
  async detail(visitId: string, upTo?: number): Promise<VisitDetail> {
    assertUuid(visitId, 'Visit');
    const v = await this.db
      .selectFrom('visits')
      .innerJoin('users', 'users.id', 'visits.doctor_id')
      .select([
        'visits.id',
        'visits.patient_id',
        'visits.doctor_id',
        'users.display_name',
        'users.specialty',
        'visits.visit_date',
        'visits.status',
        'visits.diagnosis',
        'visits.icd10_code',
        'visits.is_seed',
        'visits.signed_at',
        'visits.follow_up',
        currentVersion.as('version'),
      ])
      .where('visits.id', '=', visitId)
      .executeTakeFirst();
    if (!v) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });

    const [investigations, diagRows, fields, rx, reports, amendments] = await Promise.all([
      this.db
        .selectFrom('investigation_orders')
        .select(['test_name', 'test_code'])
        .where('visit_id', '=', visitId)
        .orderBy('position')
        .execute(),
      this.db
        .selectFrom('visit_diagnoses')
        .select(['kind', 'icd10_code', 'label', 'role', 'certainty', 'eye', 'side', 'diagnosed_on'])
        .where('visit_id', '=', visitId)
        .orderBy('position')
        .execute(),
      this.db
        .selectFrom('consult_fields')
        .select(['section', 'key', 'value', 'source', 'confirmed'])
        .where('visit_id', '=', visitId)
        .orderBy('section')
        .orderBy('key')
        .execute(),
      this.db
        .selectFrom('rx_lines')
        .innerJoin('prescriptions', 'prescriptions.id', 'rx_lines.prescription_id')
        .selectAll('rx_lines')
        .where('prescriptions.visit_id', '=', visitId)
        .orderBy('rx_lines.position')
        .execute(),
      this.db
        .selectFrom('lab_reports')
        .select(['id', 'report_date', 'lab_name', 'text_blocks'])
        .where('visit_id', '=', visitId)
        // DIG-67: values read from an uploaded report join the record only once confirmed.
        .where('confirmed', '=', true)
        .orderBy('report_date', 'desc')
        .execute(),
      this.db
        .selectFrom('visit_amendments')
        .innerJoin('users', 'users.id', 'visit_amendments.amended_by')
        .select([
          'visit_amendments.id',
          'visit_amendments.version',
          'visit_amendments.amended_by',
          'users.display_name',
          'visit_amendments.reason',
          'visit_amendments.changes',
          'visit_amendments.created_at',
        ])
        .where('visit_amendments.visit_id', '=', visitId)
        .orderBy('visit_amendments.version')
        .execute(),
    ]);

    const values = reports.length
      ? await this.db
          .selectFrom('lab_values')
          .select(['lab_report_id', 'test_code', 'test_name', 'value_text', 'unit', 'ref_range', 'flag'])
          .where(
            'lab_report_id',
            'in',
            reports.map((r) => r.id),
          )
          .orderBy('test_code')
          .execute()
      : [];

    const labReports: LabReport[] = reports.map((r) => ({
      id: r.id,
      reportDate: r.report_date,
      labName: r.lab_name,
      textBlocks: r.text_blocks ?? [],
      values: values
        .filter((lv) => lv.lab_report_id === r.id)
        .map((lv) => ({
          testCode: lv.test_code,
          testName: lv.test_name,
          value: lv.value_text,
          unit: lv.unit,
          refRange: lv.ref_range,
          flag: lv.flag,
        })),
    }));

    let rxLines: RxLine[] = rx.map((l) => ({
      id: l.id,
      medicineBrand: l.medicine_brand,
      medicineId: l.medicine_id,
      route: l.route,
      medicineGeneric: l.medicine_generic,
      form: l.form,
      eye: l.eye,
      side: l.side,
      applyTo: l.apply_to,
      dose: l.dose,
      frequency: l.frequency,
      timing: l.timing,
      duration: l.duration,
      taper: l.taper,
      instructionsEn: l.instructions_en,
      instructionsLocal: l.instructions_local,
      instructionsLanguage: l.instructions_language,
    }));

    // Seed visits predate visit_diagnoses and carry their one diagnosis on the visit row.
    const diagnoses: RecordedDiagnosis[] = diagRows.length
      ? diagRows.map((d) => ({
          kind: d.kind,
          icd10Code: d.icd10_code,
          label: d.label,
          role: d.role,
          certainty: d.certainty,
          eye: d.eye,
          side: d.side,
          diagnosedOn: d.diagnosed_on ?? v.visit_date,
        }))
      : v.diagnosis
        ? [
            {
              kind: v.icd10_code ? 'icd10' : 'misc',
              icd10Code: v.icd10_code,
              label: v.diagnosis,
              role: 'primary',
              certainty: 'final',
              eye: null,
              diagnosedOn: v.visit_date,
            },
          ]
        : [];

    // DIG-97: the record shows the latest version. The signed rows stay as they were (the
    // triggers keep them read-only); each amendment's changes are applied on top, oldest first.
    const current = new Map<string, ConsultField>(fields.map((f) => [`${f.section}.${f.key}`, { ...f }]));
    let currentDiagnoses: RecordedDiagnosis[] = diagnoses;
    let currentInvestigations: InvestigationOrder[] = investigations.map((o) => ({
      testName: o.test_name,
      testCode: o.test_code,
    }));
    let currentFollowUp = v.follow_up;
    const latestVersion = Number(v.version);
    if (upTo !== undefined && (!Number.isInteger(upTo) || upTo < 1 || upTo > latestVersion)) {
      throw new NotFoundException({ code: 'no_such_version', message: 'This visit has no such version' });
    }
    const applied = upTo === undefined ? amendments : amendments.filter((a) => a.version <= upTo);
    const amendmentList: VisitAmendment[] = applied.map((a) => {
      const c = (typeof a.changes === 'string' ? JSON.parse(a.changes) : a.changes) as AmendmentChanges;
      for (const f of c.fields ?? []) current.set(`${f.section}.${f.key}`, { ...f });
      if (c.diagnoses) {
        currentDiagnoses = c.diagnoses.map((d, i) => ({
          ...d,
          role: d.role ?? (i === 0 ? 'primary' : 'comorbidity'),
          certainty: d.certainty ?? 'final',
          eye: d.eye ?? null,
          side: d.side ?? null,
          diagnosedOn: d.diagnosedOn ?? v.visit_date,
        }));
      }
      if (c.investigations) currentInvestigations = c.investigations;
      if (c.rxLines) rxLines = c.rxLines.map((l) => ({ ...l, medicineBrand: null }));
      if (c.followUp !== undefined) currentFollowUp = c.followUp;
      return {
        id: a.id,
        version: a.version,
        amendedBy: a.amended_by,
        amendedByName: a.display_name,
        reason: a.reason,
        fields: c.fields ?? [],
        diagnoses: c.diagnoses ?? null,
        investigations: c.investigations ?? null,
        rxLines: c.rxLines ?? null,
        followUp: c.followUp,
        createdAt: a.created_at.toISOString(),
      };
    });
    const consultFields: ConsultField[] = [...current.values()]
      // Cleared in an edit: the amendment keeps the empty value, the record leaves it out.
      .filter((f) => f.value !== '')
      .sort((x, y) => x.section.localeCompare(y.section) || x.key.localeCompare(y.key));
    const primary = currentDiagnoses.find((d) => d.role === 'primary') ?? currentDiagnoses[0];
    const last = applied[applied.length - 1];

    return {
      id: v.id,
      patientId: v.patient_id,
      doctorId: v.doctor_id,
      doctorName: v.display_name,
      doctorSpecialty: v.specialty,
      visitDate: v.visit_date,
      status: v.status,
      version: upTo ?? latestVersion,
      latestVersion,
      diagnosis: last && primary ? primary.label : v.diagnosis,
      diagnosisCode: last && primary ? primary.icd10Code : v.icd10_code,
      editedAt: last?.created_at.toISOString() ?? null,
      isSeed: v.is_seed,
      signedAt: v.signed_at?.toISOString() ?? null,
      followUp: currentFollowUp,
      diagnoses: currentDiagnoses,
      investigations: currentInvestigations,
      fields: consultFields,
      rxLines,
      labReports,
      amendments: amendmentList,
    };
  }

  /**
   * The list parts of a draft (diagnoses, tests, Rx, follow-up), each newest-edit-wins by its own
   * client time. Also used when the doctor accepts a dictated proposal (DIG-59), inside that
   * decision's transaction.
   */
  async writeLists(
    trx: Trx,
    visitId: string,
    input: VisitDraftInput,
    now: Date,
    locked?: Awaited<ReturnType<VisitsService['lockVisit']>>,
  ): Promise<void> {
    const v = locked ?? (await this.lockVisit(trx, visitId));
    if (input.diagnoses && input.diagnosesClientUpdatedAt) {
      const at = clampToNow(input.diagnosesClientUpdatedAt, now);
      const stored = v.diagnoses_client_updated_at;
      if (!stored || stored.getTime() <= at.getTime()) {
        await trx.deleteFrom('visit_diagnoses').where('visit_id', '=', visitId).execute();
        if (input.diagnoses.length) {
          await trx
            .insertInto('visit_diagnoses')
            .values(
              input.diagnoses.map((d, i) => ({
                visit_id: visitId,
                position: i + 1,
                kind: d.kind,
                icd10_code: d.icd10Code,
                label: d.label,
                role: d.role ?? (i === 0 ? 'primary' : 'comorbidity'),
                certainty: d.certainty ?? 'final',
                eye: d.eye ?? null,
                side: d.side ?? null,
                diagnosed_on: d.diagnosedOn ?? v.visit_date,
              })),
            )
            .execute();
        }
        await trx
          .updateTable('visits')
          .set({ diagnoses_client_updated_at: at })
          .where('id', '=', visitId)
          .execute();
      }
    }

    if (input.investigations && input.investigationsClientUpdatedAt) {
      const at = clampToNow(input.investigationsClientUpdatedAt, now);
      const stored = v.investigations_client_updated_at;
      if (!stored || stored.getTime() <= at.getTime()) {
        await trx.deleteFrom('investigation_orders').where('visit_id', '=', visitId).execute();
        if (input.investigations.length) {
          await trx
            .insertInto('investigation_orders')
            .values(
              input.investigations.map((o, i) => ({
                visit_id: visitId,
                position: i + 1,
                test_name: o.testName,
                test_code: o.testCode,
              })),
            )
            .execute();
        }
        await trx
          .updateTable('visits')
          .set({ investigations_client_updated_at: at })
          .where('id', '=', visitId)
          .execute();
      }
    }

    if (input.rxLines && input.rxClientUpdatedAt) {
      const at = clampToNow(input.rxClientUpdatedAt, now);
      const stored = v.rx_client_updated_at;
      if (!stored || stored.getTime() <= at.getTime()) {
        await this.writeRx(trx, visitId, input.rxLines);
        await trx.updateTable('visits').set({ rx_client_updated_at: at }).where('id', '=', visitId).execute();
      }
    }

    if (input.followUp !== undefined) {
      await trx.updateTable('visits').set({ follow_up: input.followUp }).where('id', '=', visitId).execute();
    }
  }

  private async lockVisit(trx: Trx, visitId: string) {
    const v = await trx
      .selectFrom('visits')
      .select([
        'id',
        'patient_id',
        'doctor_id',
        'status',
        'version',
        'diagnoses_client_updated_at',
        'investigations_client_updated_at',
        'rx_client_updated_at',
        'visit_date',
        'signed_at',
      ])
      .where('id', '=', visitId)
      .forUpdate()
      .executeTakeFirst();
    if (!v) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
    return v;
  }

  /** DIG-71: the advisory warnings the doctor signed or saved past. Rule ids only, no text. */
  private async logOverrides(trx: Trx, user: AuthUser, visitId: string, overrides?: RxOverride[]) {
    if (!overrides?.length) return;
    await trx
      .insertInto('rx_overrides')
      .values(
        overrides.map((o) => ({
          visit_id: visitId,
          rx_line_id: o.rxLineId,
          kind: o.kind,
          rule: o.rule,
          overridden_by: user.id,
        })),
      )
      .execute();
  }

  /** Replaces the visit's prescription lines (DIG-70). The signed-visit triggers guard both tables. */
  private async writeRx(trx: Trx, visitId: string, lines: RxLineInput[]): Promise<void> {
    const rx = await trx
      .insertInto('prescriptions')
      .values({ visit_id: visitId, advice: null, pdf_s3_key: null })
      .onConflict((oc) =>
        oc.column('visit_id').doUpdateSet({ visit_id: (eb) => eb.ref('excluded.visit_id') }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
    await trx.deleteFrom('rx_lines').where('prescription_id', '=', rx.id).execute();
    if (!lines.length) return;
    await trx
      .insertInto('rx_lines')
      .values(
        lines.map((l, i) => ({
          id: l.id,
          prescription_id: rx.id,
          position: i + 1,
          medicine_brand: null,
          medicine_id: l.medicineId,
          route: l.route,
          medicine_generic: l.medicineGeneric,
          form: l.form,
          eye: l.eye,
          side: l.side ?? null,
          apply_to: l.applyTo ?? null,
          dose: l.dose,
          frequency: l.frequency,
          timing: l.timing,
          duration: l.duration,
          taper: l.taper,
          instructions_en: l.instructionsEn,
          instructions_local: l.instructionsLocal,
          instructions_language: l.instructionsLanguage as 'mr' | 'hi' | 'gu' | null,
        })),
      )
      .execute();
  }

  private notYours(): ForbiddenException {
    return new ForbiddenException({
      code: 'not_your_visit',
      message: 'Only the visit’s doctor can change it',
    });
  }
}
