import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  FEEDBACK_NOTE_MAX,
  FEEDBACK_SCREEN_MAX,
  FEEDBACK_VERSION_MAX,
  type FeedbackResult,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { logger } from '../logging/logger';
import { VoiceNoteService } from './voice-note.service';

const SCREEN_RE = /^[\w\-/()[\].]{1,80}$/;

export interface FeedbackInput {
  screen: string;
  appVersion: string;
  note: string | null;
}

function bad(message: string): never {
  throw new BadRequestException({ code: 'invalid_body', message });
}

export function parseFeedbackInput(body: Record<string, unknown>, hasVoice: boolean): FeedbackInput {
  const screen = typeof body.screen === 'string' ? body.screen.trim() : '';
  if (!screen || screen.length > FEEDBACK_SCREEN_MAX || !SCREEN_RE.test(screen))
    bad('screen must be the app route, e.g. /consult');
  const appVersion = typeof body.appVersion === 'string' ? body.appVersion.trim() : '';
  if (!appVersion || appVersion.length > FEEDBACK_VERSION_MAX) bad('appVersion is required');
  const raw = typeof body.note === 'string' ? body.note.trim() : '';
  if (raw.length > FEEDBACK_NOTE_MAX) bad(`note can be at most ${FEEDBACK_NOTE_MAX} characters`);
  if (!raw && !hasVoice) bad('send a note, a voice note, or both');
  return { screen, appVersion, note: raw || null };
}

/**
 * DIG-78: feedback from the button on every screen. The voice note is turned into text and the
 * audio is dropped (VoiceNoteService); only ids and counts are logged.
 */
@Injectable()
export class FeedbackService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly voiceNotes: VoiceNoteService,
  ) {}

  async add(user: AuthUser, input: FeedbackInput, voice: Buffer | null): Promise<FeedbackResult> {
    const heard = await this.voiceNotes.read(voice);
    const seconds = heard.seconds;

    const row = await this.db
      .insertInto('app_feedback')
      .values({
        user_id: user.id,
        screen: input.screen,
        app_version: input.appVersion,
        note: input.note,
        voice_status: heard.status,
        voice_seconds: seconds,
        transcript: heard.text,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    await this.voiceNotes.recordUsage(user.id, heard, { feedbackId: row.id });
    logger.info(
      { feedbackId: row.id, screen: input.screen, voice: heard.status, seconds, typed: !!input.note },
      'feedback saved',
    );
    return { id: row.id, voiceStatus: heard.status, transcript: heard.text };
  }
}
