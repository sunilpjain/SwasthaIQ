import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  OcrEngine,
  OcrEngineRead,
  OcrLine,
  ReportStatus,
  ScanReading,
  StructureStatus,
  VisitScan,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import type { FileStore } from '../files/file-store';
import type { Job, JobQueue } from '../jobs/job-queue';
import { FILES, JOBS } from '../jobs/tokens';
import { logger } from '../logging/logger';
import { assertUuid } from '../patients/patient-row';
import { sniffType, toStoredFile, type UploadPart } from '../reports/report-files';
import { SettingsService } from '../settings/settings.service';
import { UsageService } from '../usage/usage.service';
import { NOTE_STRUCTURER, type NoteStructurer } from '../dictation/note-structurer';
import { chooseReading } from './ocr-choose';
import { meanConfidence, OCR_ENGINES_TOKEN, OcrError, type OcrReader, type PageImage } from './ocr-engine';

/**
 * DIG-62: pages scanned in a consult (a handwritten note, an old record), kept with the visit.
 * DIG-63: each scan is read in the background by both OCR engines (Textract and Claude vision,
 * unless the admin forces one); both readings are kept and a fixed rule picks the one the doctor
 * sees. A failure that may pass is retried by the job queue, 3 tries in all, then the scan is
 * marked failed and the app says so. DIG-64: the reading is then structured into proposals for
 * the note (ScanStructuringService). Page text is never logged: ids, counts and timings only.
 */

/** Reading attempts per scan (the SQS queue's maxReceiveCount is the same). */
export const MAX_OCR_ATTEMPTS = 3;

/** Thrown to leave the job on the queue for another try. */
export class RetryLater extends Error {
  constructor(readonly scanId: string) {
    super('scan reading will be retried');
  }
}

type ScanRow = {
  id: string;
  patient_id: string;
  visit_id: string | null;
  pages: number | null;
  bytes: number;
  created_at: Date;
  display_name: string;
  status: ReportStatus;
  error_code: string | null;
  engine: OcrEngine | null;
  line_count: number | null;
  structure_status: StructureStatus | null;
};

const toScan = (r: ScanRow): VisitScan => ({
  id: r.id,
  patientId: r.patient_id,
  visitId: r.visit_id ?? '',
  pages: r.pages,
  bytes: r.bytes,
  createdAt: new Date(r.created_at).toISOString(),
  createdByName: r.display_name,
  status: r.status,
  errorCode: r.error_code,
  engine: r.engine,
  lines: r.line_count === null ? null : Number(r.line_count),
  structureStatus: r.structure_status,
});

/** Where each page photo of a multi-page scan is kept, beside the PDF that is viewed. */
export const pageKey = (patientId: string, scanId: string, page: number) =>
  `patients/${patientId}/scans/${scanId}/page-${page}`;

type EngineOutcome =
  | { engine: OcrEngine; ok: true; lines: OcrLine[]; ms: number }
  | { engine: OcrEngine; ok: false; error: OcrError; ms: number };

@Injectable()
export class ScansService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILES) private readonly files: FileStore,
    @Inject(JOBS) private readonly jobs: JobQueue,
    @Inject(OCR_ENGINES_TOKEN) private readonly readers: OcrReader[],
    @Inject(NOTE_STRUCTURER) private readonly structurer: NoteStructurer,
    private readonly settings: SettingsService,
    private readonly usage: UsageService,
  ) {}

  /**
   * Only the visit's own doctor adds pages; a signed visit still takes them (an upload queued
   * offline may arrive after signing). Pages are photos (the scanner's JPEGs). A retried upload
   * (same clientUploadId) returns the first.
   */
  async upload(
    user: AuthUser,
    visitId: string,
    clientUploadId: string | null,
    parts: UploadPart[],
  ): Promise<VisitScan> {
    assertUuid(visitId, 'Visit');
    const visit = await this.db
      .selectFrom('visits')
      .select(['patient_id', 'doctor_id'])
      .where('id', '=', visitId)
      .executeTakeFirst();
    if (!visit) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
    if (visit.doctor_id !== user.id) {
      throw new ForbiddenException({
        code: 'not_your_visit',
        message: 'This visit belongs to another doctor',
      });
    }

    const earlier = await this.byClientId(user.id, clientUploadId);
    if (earlier) return this.scan(earlier);

    const stored = await toStoredFile(parts);
    if (parts.some((p) => sniffType(p.buffer) === 'application/pdf')) {
      throw new BadRequestException({
        code: 'unsupported_file',
        message: 'Scanned pages must be JPG or PNG photos',
      });
    }
    const id = randomUUID();
    const ext =
      stored.mimeType === 'application/pdf' ? 'pdf' : stored.mimeType === 'image/png' ? 'png' : 'jpg';
    const key = `patients/${visit.patient_id}/scans/${id}.${ext}`;
    await this.files.put(key, stored.body, stored.mimeType);
    // Several pages are viewed as one PDF; the photos are kept too, for the OCR engines.
    if (parts.length > 1) {
      for (const [i, p] of parts.entries()) {
        await this.files.put(
          pageKey(visit.patient_id, id, i + 1),
          p.buffer,
          sniffType(p.buffer) ?? 'image/jpeg',
        );
      }
    }
    try {
      await this.db
        .insertInto('attachments')
        .values({
          id,
          patient_id: visit.patient_id,
          visit_id: visitId,
          kind: 'scan',
          s3_key: key,
          mime_type: stored.mimeType,
          bytes: stored.body.length,
          pages: stored.pages,
          status: 'processing',
          client_upload_id: clientUploadId,
          created_by: user.id,
        })
        .execute();
    } catch (err) {
      const winner = await this.byClientId(user.id, clientUploadId);
      if (winner) return this.scan(winner);
      throw err;
    }
    await this.jobs.send({ type: 'read-scan', attachmentId: id });
    logger.info({ scanId: id, visitId, pages: stored.pages, bytes: stored.body.length }, 'scan uploaded');
    return this.scan(id);
  }

  /** The visit's scanned pages, oldest first. Both doctors can read them. */
  async list(visitId: string): Promise<VisitScan[]> {
    assertUuid(visitId, 'Visit');
    const rows = await this.scanQuery()
      .where('attachments.visit_id', '=', visitId)
      .orderBy('attachments.created_at')
      .execute();
    return rows.map(toScan);
  }

  /** The text read from a scan (the chosen engine's lines) and how each engine did. */
  async reading(id: string): Promise<ScanReading> {
    const scan = await this.scan(id);
    const reads = await this.db
      .selectFrom('scan_reads')
      .select(['engine', 'status', 'error_code', 'lines', 'mean_confidence', 'chosen', 'ms'])
      .where('attachment_id', '=', id)
      .orderBy('engine')
      .execute();
    const chosen = reads.find((r) => r.chosen);
    return {
      scanId: id,
      status: scan.status,
      structureStatus: scan.structureStatus,
      errorCode: scan.errorCode,
      engine: chosen?.engine ?? null,
      lines: chosen?.lines ?? [],
      reads: reads.map((r): OcrEngineRead => ({
        engine: r.engine,
        status: r.status,
        errorCode: r.error_code,
        lines: r.lines.length,
        meanConfidence: r.mean_confidence === null ? null : Number(r.mean_confidence),
        chosen: r.chosen,
        ms: r.ms,
      })),
    };
  }

  /**
   * Background job: read the scan. Engines that already read it on an earlier try are not run
   * again. A failure that may pass leaves the job for another try (RetryLater), up to
   * MAX_OCR_ATTEMPTS; then, or on a failure that will not pass, the scan is marked failed.
   */
  async handle(job: Job): Promise<void> {
    if (job.type !== 'read-scan') return;
    const a = await this.db
      .updateTable('attachments')
      .set((eb) => ({ ocr_attempts: eb('ocr_attempts', '+', 1) }))
      .where('id', '=', job.attachmentId)
      .where('kind', '=', 'scan')
      .where('status', '=', 'processing')
      .returning([
        'id',
        'patient_id',
        'visit_id',
        'mime_type',
        's3_key',
        'pages',
        'created_by',
        'ocr_attempts',
      ])
      .executeTakeFirst();
    if (!a) return; // already read, or gone

    const pages = await this.pages(a);
    if (!pages) return this.fail(a.id, 'file_missing');

    const { engine: setting } = await this.settings.ocrEngine();
    const wanted = this.readers.filter((r) => setting === 'both' || r.engine === setting);
    const done = await this.db
      .selectFrom('scan_reads')
      .select(['engine', 'lines'])
      .where('attachment_id', '=', a.id)
      .where('status', '=', 'ok')
      .execute();
    const todo = wanted.filter((r) => !done.some((d) => d.engine === r.engine));

    const outcomes = await Promise.all(todo.map((r) => this.runEngine(r, pages, a.id, a.created_by)));
    for (const o of outcomes) await this.saveRead(a.id, o);

    const candidates = [
      ...done.filter((d) => wanted.some((r) => r.engine === d.engine)),
      ...outcomes.flatMap((o) => (o.ok ? [{ engine: o.engine, lines: o.lines }] : [])),
    ];
    const chosen = chooseReading(candidates);
    if (chosen) {
      // DIG-64: structure the reading into proposals, unless the visit was signed meanwhile.
      const structure = this.structurer.available && a.visit_id ? await this.isDraft(a.visit_id) : false;
      await this.db.transaction().execute(async (trx) => {
        await trx
          .updateTable('scan_reads')
          .set({ chosen: false })
          .where('attachment_id', '=', a.id)
          .execute();
        await trx
          .updateTable('scan_reads')
          .set({ chosen: true })
          .where('attachment_id', '=', a.id)
          .where('engine', '=', chosen)
          .execute();
        await trx
          .updateTable('attachments')
          .set({
            status: 'ready',
            error_code: null,
            read_at: new Date(),
            ...(structure ? { structure_status: 'pending' as const } : {}),
          })
          .where('id', '=', a.id)
          .execute();
      });
      const lines = candidates.find((c) => c.engine === chosen)?.lines.length ?? 0;
      logger.info({ scanId: a.id, engine: chosen, lines, attempt: a.ocr_attempts }, 'scan read');
      if (structure) {
        await this.jobs.send({ type: 'structure-scan', attachmentId: a.id }).catch(async (err: unknown) => {
          logger.error({ scanId: a.id, err: (err as Error).message }, 'scan structuring not queued');
          await this.db
            .updateTable('attachments')
            .set({ structure_status: 'failed' })
            .where('id', '=', a.id)
            .execute();
        });
      }
      return;
    }

    const errors = outcomes.flatMap((o) => (o.ok ? [] : [o.error]));
    if (!errors.length) return this.fail(a.id, wanted.length ? 'no_text' : 'not_configured');
    const passing = errors.filter((e) => !e.permanent);
    if (passing.length && a.ocr_attempts < MAX_OCR_ATTEMPTS) {
      logger.warn(
        { scanId: a.id, attempt: a.ocr_attempts, codes: errors.map((e) => e.reason) },
        'scan reading will be retried',
      );
      throw new RetryLater(a.id);
    }
    const permanent = errors.find((e) => e.permanent);
    return this.fail(a.id, permanent?.reason ?? 'read_failed');
  }

  private async runEngine(
    reader: OcrReader,
    pages: PageImage[],
    scanId: string,
    userId: string,
  ): Promise<EngineOutcome> {
    const started = Date.now();
    try {
      const r = await reader.read(pages);
      await this.usage.record(
        userId,
        reader.engine === 'textract' ? 'ocr.textract' : 'ai.scan_read',
        {
          scanId,
          engine: reader.engine,
          model: r.model,
          pages: pages.length,
          lines: r.lines.length,
          ms: r.ms,
          ...(r.inputTokens === undefined
            ? {}
            : { inputTokens: r.inputTokens, outputTokens: r.outputTokens ?? 0 }),
        },
        { units: r.units, unitType: r.unitType, costInr: r.costInr },
      );
      return { engine: reader.engine, ok: true, lines: r.lines, ms: r.ms };
    } catch (err) {
      const error = err instanceof OcrError ? err : new OcrError('read_failed', false);
      if (!(err instanceof OcrError)) {
        logger.error({ scanId, engine: reader.engine, err: (err as Error).name }, 'scan engine failed');
      }
      return { engine: reader.engine, ok: false, error, ms: Date.now() - started };
    }
  }

  private async saveRead(scanId: string, o: EngineOutcome): Promise<void> {
    const values = o.ok
      ? {
          status: 'ok' as const,
          error_code: null,
          lines: JSON.stringify(o.lines),
          mean_confidence: meanConfidence(o.lines),
          ms: o.ms,
        }
      : {
          status: 'failed' as const,
          error_code: o.error.reason.slice(0, 40),
          lines: '[]',
          mean_confidence: null,
          ms: o.ms,
        };
    await this.db
      .insertInto('scan_reads')
      .values({ attachment_id: scanId, engine: o.engine, ...values })
      .onConflict((oc) => oc.columns(['attachment_id', 'engine']).doUpdateSet(values))
      .execute();
  }

  /** The page photos: the stored file for one page, else the photos kept beside the PDF. */
  private async pages(a: {
    id: string;
    patient_id: string;
    mime_type: string;
    s3_key: string;
    pages: number | null;
  }): Promise<PageImage[] | null> {
    if (a.mime_type === 'image/jpeg' || a.mime_type === 'image/png') {
      const body = await this.files.get(a.s3_key);
      return body ? [{ data: body, mediaType: a.mime_type }] : null;
    }
    const out: PageImage[] = [];
    for (let n = 1; n <= (a.pages ?? 0); n++) {
      const body = await this.files.get(pageKey(a.patient_id, a.id, n));
      const type = body ? sniffType(body) : null;
      if (!body || (type !== 'image/jpeg' && type !== 'image/png')) return null;
      out.push({ data: body, mediaType: type });
    }
    return out.length ? out : null;
  }

  private async isDraft(visitId: string): Promise<boolean> {
    const v = await this.db
      .selectFrom('visits')
      .select('status')
      .where('id', '=', visitId)
      .executeTakeFirst();
    return v?.status === 'draft';
  }

  private async fail(id: string, code: string): Promise<void> {
    logger.warn({ scanId: id, code }, 'scan not read');
    await this.db
      .updateTable('attachments')
      .set({ status: 'failed', error_code: code.slice(0, 40), read_at: new Date() })
      .where('id', '=', id)
      .execute();
  }

  private async scan(id: string): Promise<VisitScan> {
    assertUuid(id, 'Scan');
    const row = await this.scanQuery().where('attachments.id', '=', id).executeTakeFirst();
    if (!row) throw new NotFoundException({ code: 'not_found', message: 'Scan not found' });
    return toScan(row);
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

  private scanQuery() {
    return this.db
      .selectFrom('attachments')
      .innerJoin('users', 'users.id', 'attachments.created_by')
      .leftJoin('scan_reads', (j) =>
        j.onRef('scan_reads.attachment_id', '=', 'attachments.id').on('scan_reads.chosen', '=', true),
      )
      .select((eb) => [
        'attachments.id',
        'attachments.patient_id',
        'attachments.visit_id',
        'attachments.pages',
        'attachments.bytes',
        'attachments.created_at',
        'attachments.status',
        'attachments.error_code',
        'attachments.structure_status',
        'users.display_name',
        'scan_reads.engine',
        eb.fn<number>('jsonb_array_length', ['scan_reads.lines']).as('line_count'),
      ])
      .where('attachments.kind', '=', 'scan');
  }
}
