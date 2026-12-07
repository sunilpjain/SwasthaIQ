import { Inject, Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import {
  DICTATION_MAX_CHUNK_BYTES,
  DICTATION_MAX_SECONDS,
  DICTATION_SAMPLE_RATE,
  DICTATION_SECTIONS,
  type Dictation,
  type DictationSection,
  type DictationErrorCode,
  type DictationSegment,
  type DictationServerEvent,
} from '@swasthyaiq/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import type { JobQueue } from '../jobs/job-queue';
import { JOBS } from '../jobs/tokens';
import { logger } from '../logging/logger';
import { assertUuid, isUuid } from '../patients/patient-row';
import { sttCostInr } from '../usage/ai-cost';
import { UsageService } from '../usage/usage.service';
import { NOTE_STRUCTURER, type NoteStructurer } from './note-structurer';
import { SPEECH_ENGINE, type SpeechEngine, type SpeechSession } from './speech-engine';

/**
 * DIG-57: relays a doctor's live dictation to the speech engine and streams the text back.
 * One relay per phone socket, one dictation at a time. A pause or a dropped socket ends the
 * engine session; "start" with the dictation id continues it, numbering segments on.
 * Logs and usage carry ids, seconds and latencies only, never transcript text.
 */

const BYTES_PER_SECOND = DICTATION_SAMPLE_RATE * 2;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

class DictationError extends Error {
  constructor(
    readonly code: DictationErrorCode,
    message: string,
    readonly fatal = false,
  ) {
    super(message);
  }
}

interface Active {
  id: string;
  nextSeq: number;
  /** Seconds saved from earlier runs. */
  savedSeconds: number;
  /** Engine session for the current run (opened on the first audio). */
  session: SpeechSession | null;
  opening: Promise<void> | null;
  /** Audio that arrived while the session was opening. */
  pending: Buffer[];
  runBytes: number;
  runStartedAt: number;
  firstWordMs: number | null;
  finals: number;
  /** An engine failure ends the run; audio is refused until the phone sends start again. */
  failed: boolean;
  /** Segment writes, in order. */
  writes: Promise<void>;
}

export type Emit = (msg: DictationServerEvent) => void;

@Injectable()
export class DictationService {
  /**
   * Runs being ended, by dictation id. A phone that reconnects straight after its socket dropped
   * must wait for the old run's seconds to be saved, or it would resume from the old total and
   * save over them.
   */
  private readonly ending = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SPEECH_ENGINE) private readonly engine: SpeechEngine,
    private readonly usage: UsageService,
    private readonly audit: AuditService,
    @Inject(JOBS) private readonly jobs: JobQueue,
    @Inject(NOTE_STRUCTURER) private readonly structurer: NoteStructurer,
  ) {}

  relay(user: AuthUser, emit: Emit): DictationRelay {
    return new DictationRelay(this, user, emit);
  }

  openSession(r: DictationRelay, a: Active): Promise<SpeechSession> {
    return this.engine.open({
      partial: (text, language) => r.onPartial(a, text, language),
      final: (text, language) => r.onFinal(a, text, language),
      failed: (code) => r.onEngineFailed(a, code),
    });
  }

  // ---------------------------------------------------------------- storage

  async begin(
    user: AuthUser,
    visitId: string,
    dictationId: string | undefined,
    section: DictationSection = 'history',
  ): Promise<{ active: Active; segments: DictationSegment[] }> {
    if (!isUuid(visitId)) throw new DictationError('invalid_input', 'visitId must be a UUID');
    if (dictationId !== undefined && !isUuid(dictationId))
      throw new DictationError('invalid_input', 'dictationId must be a UUID');
    const v = await this.db
      .selectFrom('visits')
      .select(['doctor_id', 'status'])
      .where('id', '=', visitId)
      .executeTakeFirst();
    if (!v) throw new DictationError('not_found', 'Visit not found; save the draft first', true);
    if (v.doctor_id !== user.id)
      throw new DictationError('not_your_visit', 'Only the visit’s doctor can dictate', true);
    if (v.status === 'signed') throw new DictationError('visit_signed', 'Visit is signed', true);
    if (!this.engine.available)
      throw new DictationError('not_configured', 'Dictation is not available on this server', true);

    let id: string;
    let savedSeconds = 0;
    let segments: DictationSegment[] = [];
    if (dictationId) {
      await this.ending.get(dictationId);
      const d = await this.db
        .selectFrom('dictations')
        .select(['id', 'status', 'audio_seconds'])
        .where('id', '=', dictationId)
        .where('visit_id', '=', visitId)
        .where('doctor_id', '=', user.id)
        .executeTakeFirst();
      if (!d) throw new DictationError('not_found', 'Dictation not found', true);
      if (d.status === 'stopped') throw new DictationError('invalid_input', 'Dictation is stopped', true);
      id = d.id;
      savedSeconds = Number(d.audio_seconds);
      if (savedSeconds >= DICTATION_MAX_SECONDS)
        throw new DictationError('too_long', 'Dictation is at its 20-minute limit', true);
      segments = await this.segments(id);
    } else {
      const row = await this.db
        .insertInto('dictations')
        .values({ visit_id: visitId, doctor_id: user.id, engine: this.engine.name, section })
        .returning('id')
        .executeTakeFirstOrThrow();
      id = row.id;
      await this.audit.record({
        userId: user.id,
        username: user.username,
        action: 'dictation.start',
        entityType: 'dictation',
        entityId: id,
        path: '/ws',
      });
    }
    const active: Active = {
      id,
      nextSeq: (segments.at(-1)?.seq ?? 0) + 1,
      savedSeconds,
      session: null,
      opening: null,
      pending: [],
      runBytes: 0,
      runStartedAt: 0,
      firstWordMs: null,
      finals: 0,
      failed: false,
      writes: Promise.resolve(),
    };
    return { active, segments };
  }

  saveSegment(a: Active, seg: DictationSegment): Promise<void> {
    a.writes = a.writes
      .then(async () => {
        await this.db
          .insertInto('dictation_segments')
          .values({ dictation_id: a.id, seq: seg.seq, text: seg.text, language: seg.language })
          .execute();
      })
      .catch((err: unknown) => {
        logger.error({ dictationId: a.id, seq: seg.seq, err: (err as Error).message }, 'segment not saved');
      });
    return a.writes;
  }

  /** Ends the engine run: waits for the last final, saves the seconds, records usage. */
  async endRun(user: AuthUser, a: Active, stop: boolean): Promise<number> {
    const p = this.finishRun(user, a, stop);
    await this.whileEnding(a.id, p);
    return p;
  }

  /** Resuming this dictation waits for `p` (its run being ended) to settle. */
  whileEnding(dictationId: string, p: Promise<unknown>): Promise<unknown> {
    const done = p
      .catch(() => undefined)
      .finally(() => {
        if (this.ending.get(dictationId) === done) this.ending.delete(dictationId);
      });
    this.ending.set(dictationId, done);
    return done;
  }

  private async finishRun(user: AuthUser, a: Active, stop: boolean): Promise<number> {
    if (a.opening) await a.opening.catch(() => undefined);
    if (a.session) {
      const s = a.session;
      a.session = null;
      await s.finish();
    }
    await a.writes;
    const runSeconds = Math.round((a.runBytes / BYTES_PER_SECOND) * 10) / 10;
    a.savedSeconds = Math.round((a.savedSeconds + runSeconds) * 10) / 10;
    if (runSeconds > 0) {
      logger.info(
        {
          dictationId: a.id,
          engine: this.engine.name,
          runSeconds,
          firstWordMs: a.firstWordMs,
          finals: a.finals,
          wallMs: Date.now() - a.runStartedAt,
        },
        'dictation run ended',
      );
      await this.usage.record(
        user.id,
        `stt.${this.engine.name}`,
        { dictationId: a.id, seconds: runSeconds, firstWordMs: a.firstWordMs, finals: a.finals },
        { units: runSeconds, unitType: 'audio_seconds', costInr: sttCostInr(runSeconds) },
      );
    }
    a.runBytes = 0;
    a.firstWordMs = null;
    a.finals = 0;
    // DIG-59: a stopped dictation with words in it is split into proposals in the background.
    const structure = stop && this.structurer.available && a.nextSeq > 1;
    await this.db
      .updateTable('dictations')
      .set({
        audio_seconds: a.savedSeconds,
        ...(stop ? { status: 'stopped' as const, stopped_at: new Date() } : {}),
        ...(structure ? { structure_status: 'pending' as const } : {}),
      })
      .where('id', '=', a.id)
      .execute();
    if (structure) {
      await this.jobs.send({ type: 'structure-dictation', dictationId: a.id }).catch(async (err: unknown) => {
        logger.error({ dictationId: a.id, err: (err as Error).message }, 'structuring not queued');
        await this.db
          .updateTable('dictations')
          .set({ structure_status: 'failed' })
          .where('id', '=', a.id)
          .execute();
      });
    }
    if (stop)
      await this.audit.record({
        userId: user.id,
        username: user.username,
        action: 'dictation.stop',
        entityType: 'dictation',
        entityId: a.id,
        path: '/ws',
      });
    return a.savedSeconds;
  }

  private async segments(dictationId: string): Promise<DictationSegment[]> {
    const rows = await this.db
      .selectFrom('dictation_segments')
      .select(['seq', 'text', 'language'])
      .where('dictation_id', '=', dictationId)
      .orderBy('seq')
      .execute();
    return rows.map((r) => ({ seq: r.seq, text: r.text, language: r.language }));
  }

  /** GET /visits/:id/dictations: the visit's dictations, oldest first. */
  async list(user: AuthUser, visitId: string): Promise<Dictation[]> {
    assertUuid(visitId, 'Visit');
    const v = await this.db
      .selectFrom('visits')
      .select('doctor_id')
      .where('id', '=', visitId)
      .executeTakeFirst();
    if (!v) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
    if (v.doctor_id !== user.id)
      throw new ForbiddenException({
        code: 'not_your_visit',
        message: 'Only the visit’s doctor can see its dictations',
      });
    const rows = await this.db
      .selectFrom('dictations')
      .selectAll()
      .where('visit_id', '=', visitId)
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    if (!rows.length) return [];
    const segs = await this.db
      .selectFrom('dictation_segments')
      .select(['dictation_id', 'seq', 'text', 'language'])
      .where(
        'dictation_id',
        'in',
        rows.map((r) => r.id),
      )
      .orderBy('seq')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      visitId: r.visit_id,
      section: r.section,
      status: r.status,
      audioSeconds: Number(r.audio_seconds),
      createdAt: r.created_at.toISOString(),
      stoppedAt: r.stopped_at ? r.stopped_at.toISOString() : null,
      structureStatus: r.structure_status,
      segments: segs
        .filter((s) => s.dictation_id === r.id)
        .map((s) => ({ seq: s.seq, text: s.text, language: s.language })),
    }));
  }
}

/** One phone socket. Messages are handled one at a time, in order. */
export class DictationRelay {
  private active: Active | null = null;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly svc: DictationService,
    private readonly user: AuthUser,
    private readonly emit: Emit,
  ) {}

  start(data: unknown): Promise<void> {
    return this.run(async () => {
      const o = (data ?? {}) as Record<string, unknown>;
      if (typeof o.visitId !== 'string') throw new DictationError('invalid_input', 'visitId is required');
      const dictationId = o.dictationId === undefined || o.dictationId === null ? undefined : o.dictationId;
      // DIG-60: the page it is made on (Consult when not said); ignored when resuming.
      const section = o.section === undefined || o.section === null ? 'history' : o.section;
      if (typeof section !== 'string' || !(DICTATION_SECTIONS as readonly string[]).includes(section))
        throw new DictationError('invalid_input', `section must be one of ${DICTATION_SECTIONS.join(', ')}`);
      if (dictationId !== undefined && typeof dictationId !== 'string')
        throw new DictationError('invalid_input', 'dictationId must be a UUID');
      // Starting while one is going ends that run first (a resume after a reconnect, usually).
      if (this.active) {
        await this.svc.endRun(this.user, this.active, false);
        this.active = null;
      }
      const { active: a, segments } = await this.svc.begin(
        this.user,
        o.visitId,
        dictationId,
        section as DictationSection,
      );
      this.active = a;
      this.emit({
        event: 'dictation.started',
        data: { dictationId: a.id, segments, audioSeconds: a.savedSeconds },
      });
    });
  }

  audio(data: unknown): Promise<void> {
    return this.run(async () => {
      const a = this.active;
      if (!a || a.failed) throw new DictationError('not_started', 'Send dictation.start first');
      const audio = (data as { audio?: unknown } | null)?.audio;
      if (typeof audio !== 'string' || !audio || !BASE64.test(audio))
        throw new DictationError('invalid_input', 'audio must be base64 PCM');
      const pcm = Buffer.from(audio, 'base64');
      if (pcm.length > DICTATION_MAX_CHUNK_BYTES || pcm.length % 2 !== 0)
        throw new DictationError('invalid_input', 'audio chunk must be whole samples, at most 0.5 s');
      if (a.savedSeconds + (a.runBytes + pcm.length) / BYTES_PER_SECOND > DICTATION_MAX_SECONDS) {
        const seconds = await this.svc.endRun(this.user, a, true);
        this.active = null;
        this.emit({ event: 'dictation.stopped', data: { dictationId: a.id, audioSeconds: seconds } });
        throw new DictationError('too_long', 'Dictation reached its 20-minute limit and was stopped', true);
      }
      if (!a.session && !a.opening) {
        a.runStartedAt = Date.now();
        a.opening = this.svc
          .openSession(this, a)
          .then((s) => {
            if (this.closed || this.active !== a || a.failed) {
              s.abort();
              return;
            }
            a.session = s;
            for (const p of a.pending) s.send(p);
            a.pending = [];
          })
          .catch((err: unknown) => {
            logger.warn({ dictationId: a.id, code: (err as Error).message }, 'speech engine did not connect');
            this.onEngineFailed(a, (err as Error).message);
          })
          .finally(() => {
            a.opening = null;
          });
      }
      a.runBytes += pcm.length;
      if (a.session) a.session.send(pcm);
      else a.pending.push(pcm);
    });
  }

  pause(): Promise<void> {
    return this.run(async () => {
      const a = this.active;
      if (!a) throw new DictationError('not_started', 'No dictation to pause');
      const seconds = await this.svc.endRun(this.user, a, false);
      this.emit({ event: 'dictation.paused', data: { dictationId: a.id, audioSeconds: seconds } });
    });
  }

  stop(): Promise<void> {
    return this.run(async () => {
      const a = this.active;
      if (!a) throw new DictationError('not_started', 'No dictation to stop');
      const seconds = await this.svc.endRun(this.user, a, true);
      this.active = null;
      this.emit({ event: 'dictation.stopped', data: { dictationId: a.id, audioSeconds: seconds } });
    });
  }

  /** The phone's socket closed: end the run, keep the dictation open to continue. */
  close(): Promise<void> {
    this.closed = true;
    const id = this.active?.id;
    const p = this.run(async () => {
      const a = this.active;
      this.active = null;
      if (a) await this.svc.endRun(this.user, a, false);
    });
    // Registered now, not when the queue reaches it, so a fast reconnect waits for the save.
    if (id) void this.svc.whileEnding(id, p);
    return p;
  }

  onPartial(a: Active, text: string, language: string | null): void {
    if (a.firstWordMs === null && text) a.firstWordMs = Date.now() - a.runStartedAt;
    this.emit({ event: 'dictation.partial', data: { dictationId: a.id, text, language } });
  }

  onFinal(a: Active, text: string, language: string | null): void {
    if (!text) return;
    if (a.firstWordMs === null) a.firstWordMs = Date.now() - a.runStartedAt;
    const seg = { seq: a.nextSeq++, text, language };
    a.finals += 1;
    void this.svc.saveSegment(a, seg);
    this.emit({ event: 'dictation.final', data: { dictationId: a.id, ...seg } });
  }

  onEngineFailed(a: Active, code: string): void {
    logger.warn({ dictationId: a.id, code }, 'speech engine failed');
    a.failed = true;
    a.session = null;
    a.pending = [];
    this.emit({
      event: 'dictation.error',
      data: {
        code: 'engine_failed',
        message: 'The speech service stopped. What was transcribed is saved; resume to go on.',
        fatal: false,
      },
    });
  }

  private run(fn: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(fn).catch((err: unknown) => {
      if (err instanceof DictationError) {
        this.emit({
          event: 'dictation.error',
          data: { code: err.code, message: err.message, fatal: err.fatal },
        });
      } else {
        logger.error({ err: (err as Error).message }, 'dictation message failed');
        this.emit({
          event: 'dictation.error',
          data: { code: 'engine_failed', message: 'Something went wrong; resume to go on.', fatal: false },
        });
      }
    });
    return this.queue;
  }
}
