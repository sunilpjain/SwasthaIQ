import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  IST_OFFSET_MS,
  REPORT_KINDS,
  type PatientReport,
  type ReportKind,
  type ReportLabResult,
  type ReportMimeType,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { notYourPatient } from '../clinic/clinic.service';
import { DB, type Db } from '../db/database';
import type { FileStore } from '../files/file-store';
import type { Job, JobQueue } from '../jobs/job-queue';
import { FILES, JOBS } from '../jobs/tokens';
import { LabExtractionService } from '../labs/lab-extraction.service';
import { LabReadError, type LabFile } from '../labs/lab-reader';
import { logger } from '../logging/logger';
import { assertUuid, isUuid } from '../patients/patient-row';
import { toStoredFile, type UploadPart } from './report-files';

/**
 * DIG-65: lab and narrative reports added from the phone. The file is stored privately, then read
 * in the background (DIG-66): lab reports become unconfirmed lab values for the doctor to confirm
 * (DIG-67); narrative reports get a short summary. Reading failures keep the file and record a
 * fixed error code. Logs carry ids only.
 */

export interface UploadInput {
  kind: ReportKind;
  visitId: string | null;
  clientUploadId: string | null;
}

/** Checks the form fields sent with an upload. */
export function parseUploadInput(body: Record<string, unknown>): UploadInput {
  const kind = body.kind;
  if (typeof kind !== 'string' || !(REPORT_KINDS as readonly string[]).includes(kind)) {
    throw new BadRequestException({
      code: 'invalid_kind',
      message: 'kind must be lab_report or narrative_report',
    });
  }
  const id = (v: unknown, name: string): string | null => {
    if (v === undefined || v === null || v === '') return null;
    if (typeof v !== 'string' || !isUuid(v)) {
      throw new BadRequestException({ code: 'invalid_input', message: `${name} must be a UUID` });
    }
    return v;
  };
  return {
    kind: kind as ReportKind,
    visitId: id(body.visitId, 'visitId'),
    clientUploadId: id(body.clientUploadId, 'clientUploadId'),
  };
}

const EXT: Record<ReportMimeType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

const istDate = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILES) private readonly files: FileStore,
    @Inject(JOBS) private readonly jobs: JobQueue,
    private readonly extraction: LabExtractionService,
  ) {}

  /** Stores the report and queues it for reading. A retried upload (same clientUploadId) returns the first. */
  async upload(
    user: AuthUser,
    patientId: string,
    input: UploadInput,
    parts: UploadPart[],
  ): Promise<PatientReport> {
    assertUuid(patientId, 'Patient');
    const patient = await this.db
      .selectFrom('patients')
      .select('primary_doctor_id')
      .where('id', '=', patientId)
      .executeTakeFirst();
    if (!patient) throw new NotFoundException({ code: 'not_found', message: 'Patient not found' });
    // DIG-96: the other doctor's patients are view-only.
    if (patient.primary_doctor_id !== user.id) throw notYourPatient();

    const earlier = await this.byClientId(user.id, input.clientUploadId);
    if (earlier) return this.one(earlier);

    if (input.visitId) {
      const visit = await this.db
        .selectFrom('visits')
        .select(['patient_id', 'doctor_id'])
        .where('id', '=', input.visitId)
        .executeTakeFirst();
      if (!visit || visit.patient_id !== patientId) {
        throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
      }
      if (visit.doctor_id !== user.id) {
        throw new ForbiddenException({
          code: 'not_your_visit',
          message: 'This visit belongs to another doctor',
        });
      }
    }

    const stored = await toStoredFile(parts);
    const id = randomUUID();
    const key = `patients/${patientId}/reports/${id}.${EXT[stored.mimeType]}`;
    await this.files.put(key, stored.body, stored.mimeType);
    try {
      await this.db
        .insertInto('attachments')
        .values({
          id,
          patient_id: patientId,
          visit_id: input.visitId,
          kind: input.kind,
          s3_key: key,
          mime_type: stored.mimeType,
          bytes: stored.body.length,
          pages: stored.pages,
          status: 'processing',
          client_upload_id: input.clientUploadId,
          created_by: user.id,
        })
        .execute();
    } catch (err) {
      // Two copies of the same queued upload raced: the first one wins.
      const winner = await this.byClientId(user.id, input.clientUploadId);
      if (winner) return this.one(winner);
      throw err;
    }
    await this.jobs.send({ type: 'read-report', attachmentId: id });
    logger.info(
      { reportId: id, kind: input.kind, pages: stored.pages, bytes: stored.body.length },
      'report uploaded',
    );
    return this.one(id);
  }

  /** Every report of the patient, newest first. Both doctors can read them. */
  async list(patientId: string): Promise<PatientReport[]> {
    assertUuid(patientId, 'Patient');
    const rows = await this.baseQuery()
      .where('attachments.patient_id', '=', patientId)
      .orderBy('attachments.created_at', 'desc')
      .execute();
    return this.withLabs(rows);
  }

  async one(id: string): Promise<PatientReport> {
    assertUuid(id, 'Report');
    const rows = await this.baseQuery().where('attachments.id', '=', id).execute();
    const [report] = await this.withLabs(rows);
    if (!report) throw new NotFoundException({ code: 'not_found', message: 'Report not found' });
    return report;
  }

  /** The stored file, for viewing. */
  async file(id: string): Promise<{ body: Buffer; mimeType: string }> {
    assertUuid(id, 'Report');
    const a = await this.db
      .selectFrom('attachments')
      .select(['s3_key', 'mime_type'])
      .where('id', '=', id)
      .where('kind', 'in', [...REPORT_KINDS])
      .executeTakeFirst();
    const body = a ? await this.files.get(a.s3_key) : null;
    if (!a || !body) throw new NotFoundException({ code: 'not_found', message: 'Report file not found' });
    return { body, mimeType: a.mime_type };
  }

  /** Background job: read the report once. Reading failures are recorded, not retried. */
  async handle(job: Job): Promise<void> {
    if (job.type !== 'read-report') return;
    const a = await this.db
      .selectFrom('attachments')
      .select(['id', 'patient_id', 'visit_id', 'kind', 's3_key', 'mime_type', 'created_by', 'created_at'])
      .where('id', '=', job.attachmentId)
      .where('status', '=', 'processing')
      .executeTakeFirst();
    if (!a) return; // already read, or gone

    const body = await this.files.get(a.s3_key);
    if (!body) return this.fail(a.id, 'file_missing');
    const file: LabFile =
      a.mime_type === 'application/pdf'
        ? { kind: 'pdf', data: body }
        : { kind: 'images', pages: [{ data: body, mediaType: a.mime_type as 'image/jpeg' | 'image/png' }] };
    const ctx = { userId: a.created_by, reportId: a.id };

    try {
      if (a.kind === 'lab_report') {
        const report = await this.extraction.extract(file, ctx);
        await this.db.transaction().execute(async (trx) => {
          const lab = await trx
            .insertInto('lab_reports')
            .values({
              patient_id: a.patient_id,
              visit_id: a.visit_id,
              attachment_id: a.id,
              report_date: report.reportDate ?? istDate(a.created_at),
              lab_name: report.labName,
              confirmed: false,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          if (report.values.length) {
            await trx
              .insertInto('lab_values')
              .values(
                report.values.map((v, i) => ({
                  lab_report_id: lab.id,
                  test_code: v.code,
                  test_name: v.printedName,
                  value_text: v.value,
                  value_num: v.valueNum,
                  unit: v.unit,
                  ref_range: v.refRange,
                  flag: v.flag,
                  confidence: v.confidence,
                  abnormal: v.abnormal,
                  section: v.section,
                  page: v.page,
                  checks: v.checks,
                  position: i + 1,
                })),
              )
              .execute();
          }
          await trx
            .updateTable('attachments')
            .set({ status: 'ready', report_date: report.reportDate, read_at: new Date() })
            .where('id', '=', a.id)
            .execute();
        });
      } else {
        const n = await this.extraction.summarise(file, ctx);
        await this.db
          .updateTable('attachments')
          .set({
            status: 'ready',
            summary: n.summary,
            report_type: n.reportType,
            report_date: n.reportDate,
            read_at: new Date(),
          })
          .where('id', '=', a.id)
          .execute();
      }
    } catch (err) {
      if (err instanceof LabReadError) return this.fail(a.id, err.reason);
      logger.error({ reportId: a.id, err: (err as Error).name }, 'report reading failed');
      return this.fail(a.id, 'read_failed');
    }
  }

  private async fail(id: string, code: string): Promise<void> {
    logger.warn({ reportId: id, code }, 'report not read');
    await this.db
      .updateTable('attachments')
      .set({ status: 'failed', error_code: code.slice(0, 40), read_at: new Date() })
      .where('id', '=', id)
      .execute();
  }

  private async byClientId(userId: string, clientUploadId: string | null): Promise<string | null> {
    if (!clientUploadId) return null;
    const row = await this.db
      .selectFrom('attachments')
      .select('id')
      .where('created_by', '=', userId)
      .where('client_upload_id', '=', clientUploadId)
      .executeTakeFirst();
    return row?.id ?? null;
  }

  private baseQuery() {
    return this.db
      .selectFrom('attachments')
      .innerJoin('users', 'users.id', 'attachments.created_by')
      .select([
        'attachments.id',
        'attachments.patient_id',
        'attachments.visit_id',
        'attachments.kind',
        'attachments.status',
        'attachments.error_code',
        'attachments.pages',
        'attachments.bytes',
        'attachments.created_at',
        'attachments.summary',
        'attachments.report_type',
        'attachments.report_date',
        'users.display_name',
      ])
      .where('attachments.kind', 'in', [...REPORT_KINDS]);
  }

  private async withLabs(
    rows: Awaited<ReturnType<ReturnType<ReportsService['baseQuery']>['execute']>>,
  ): Promise<PatientReport[]> {
    const ids = rows.filter((r) => r.kind === 'lab_report').map((r) => r.id);
    const labs = new Map<string, ReportLabResult>();
    if (ids.length) {
      const reports = await this.db
        .selectFrom('lab_reports')
        .select(['id', 'attachment_id', 'report_date', 'lab_name', 'confirmed'])
        .where('attachment_id', 'in', ids)
        .execute();
      const values = reports.length
        ? await this.db
            .selectFrom('lab_values')
            .selectAll()
            .where(
              'lab_report_id',
              'in',
              reports.map((r) => r.id),
            )
            .orderBy('position')
            .orderBy('id')
            .execute()
        : [];
      for (const r of reports) {
        if (!r.attachment_id) continue;
        labs.set(r.attachment_id, {
          id: r.id,
          reportDate: r.report_date,
          labName: r.lab_name,
          confirmed: r.confirmed,
          values: values
            .filter((v) => v.lab_report_id === r.id)
            .map((v) => ({
              id: v.id,
              code: v.test_code,
              printedName: v.test_name,
              section: v.section,
              value: v.value_text,
              valueNum: v.value_num === null ? null : Number(v.value_num),
              unit: v.unit,
              refRange: v.ref_range,
              flag: v.flag,
              abnormal: v.abnormal,
              confidence: v.confidence === null ? 0 : Number(v.confidence),
              checks: v.checks,
              page: v.page ?? 1,
            })),
        });
      }
    }
    return rows.map((r) => ({
      id: r.id,
      patientId: r.patient_id,
      visitId: r.visit_id,
      kind: r.kind as PatientReport['kind'],
      status: r.status,
      errorCode: r.error_code,
      pages: r.pages,
      bytes: r.bytes,
      createdAt: new Date(r.created_at).toISOString(),
      createdByName: r.display_name,
      summary: r.summary,
      reportType: r.report_type,
      reportDate: r.report_date,
      lab: labs.get(r.id) ?? null,
    }));
  }
}
