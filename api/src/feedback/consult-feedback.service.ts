import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { sql } from 'kysely';
import {
  CONSULT_FEEDBACK_AREAS,
  FEEDBACK_NOTE_MAX,
  type ConsultFeedbackArea,
  type ConsultFeedbackOutcome,
  type ConsultFeedbackResult,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { logger } from '../logging/logger';
import { VoiceNoteService } from './voice-note.service';

export interface ConsultFeedbackInput {
  outcome: ConsultFeedbackOutcome;
  areas: ConsultFeedbackArea[];
  note: string | null;
}

function bad(message: string): never {
  throw new BadRequestException({ code: 'invalid_body', message });
}

/** Multipart fields: outcome (worked | not_worked), areas (comma-separated), optional note. */
export function parseConsultFeedback(body: Record<string, unknown>): ConsultFeedbackInput {
  const outcome = body.outcome;
  if (outcome !== 'worked' && outcome !== 'not_worked') bad('outcome must be worked or not_worked');
  const raw = typeof body.areas === 'string' ? body.areas : '';
  const areas = [
    ...new Set(
      raw
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean),
    ),
  ];
  for (const a of areas)
    if (!(CONSULT_FEEDBACK_AREAS as readonly string[]).includes(a))
      bad(`areas must be from ${CONSULT_FEEDBACK_AREAS.join(', ')}`);
  if (outcome === 'worked' && areas.length) bad('areas are only for "something didn\'t work"');
  if (outcome === 'not_worked' && !areas.length) bad("pick at least one area that didn't work");
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > FEEDBACK_NOTE_MAX) bad(`note can be at most ${FEEDBACK_NOTE_MAX} characters`);
  return {
    outcome,
    // Kept in the fixed order of the list, so counts and CSVs read the same way.
    areas: CONSULT_FEEDBACK_AREAS.filter((a) => areas.includes(a)),
    note: note || null,
  };
}

/**
 * DIG-92: the optional "worked / didn't work" question after Sign & save. Only the visit's own
 * doctor, only once the visit is signed; one entry per visit, replaced on a resend. The note and
 * transcript are never logged.
 */
@Injectable()
export class ConsultFeedbackService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly voiceNotes: VoiceNoteService,
  ) {}

  async save(
    user: AuthUser,
    visitId: string,
    input: ConsultFeedbackInput,
    voice: Buffer | null,
  ): Promise<ConsultFeedbackResult> {
    const v = await this.db
      .selectFrom('visits')
      .select(['doctor_id', 'status'])
      .where('id', '=', visitId)
      .executeTakeFirst();
    if (!v) throw new NotFoundException({ code: 'not_found', message: 'Visit not found' });
    if (v.doctor_id !== user.id)
      throw new ForbiddenException({
        code: 'not_your_visit',
        message: 'Only the visit’s doctor can send feedback on it',
      });
    if (v.status !== 'signed')
      throw new ConflictException({ code: 'not_signed', message: 'Feedback is for signed consults' });
    if (input.outcome === 'worked' && voice) bad('a voice note is only for "something didn\'t work"');

    const heard = await this.voiceNotes.read(voice);
    const values = {
      doctor_id: user.id,
      outcome: input.outcome,
      areas: input.areas,
      note: input.note,
      voice_status: heard.status,
      voice_seconds: heard.seconds,
      transcript: heard.text,
    };
    await this.db
      .insertInto('consult_feedback')
      .values({ visit_id: visitId, ...values })
      .onConflict((oc) => oc.column('visit_id').doUpdateSet({ ...values, updated_at: sql`now()` }))
      .execute();
    await this.voiceNotes.recordUsage(user.id, heard, { visitId });
    logger.info(
      { visitId, outcome: input.outcome, areas: input.areas, voice: heard.status, typed: !!input.note },
      'consult feedback saved',
    );
    return {
      visitId,
      outcome: input.outcome,
      areas: input.areas,
      voiceStatus: heard.status,
      transcript: heard.text,
    };
  }
}
