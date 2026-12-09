import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  DICTATION_SAMPLE_RATE,
  FEEDBACK_NOTE_MAX,
  FEEDBACK_SCREEN_MAX,
  FEEDBACK_VERSION_MAX,
  FEEDBACK_VOICE_MAX_BYTES,
  type FeedbackResult,
  type FeedbackVoiceStatus,
} from '@swasthyaiq/shared';
import type { AuthUser } from '../auth/auth.decorators';
import { DB, type Db } from '../db/database';
import { SPEECH_ENGINE, type SpeechEngine } from '../dictation/speech-engine';
import { logger } from '../logging/logger';
import { sttCostInr } from '../usage/ai-cost';
import { UsageService } from '../usage/usage.service';

/** Sarvam takes at most 0.5 s of audio per frame (DIG-57). */
const FRAME_BYTES = DICTATION_SAMPLE_RATE; // 0.5 s of 16-bit mono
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

/** Pause between frames: about 5× faster than speech, which Sarvam's realtime socket accepts. */
export const FEEDBACK_FRAME_PACE_MS = 100;
const TRANSCRIBE_TIMEOUT_MS = 25_000;

/**
 * DIG-78: feedback from the button on every screen. The voice note is turned into text with the
 * dictation speech engine and the audio is dropped; only ids and counts are logged.
 */
@Injectable()
export class FeedbackService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SPEECH_ENGINE) private readonly speech: SpeechEngine,
    private readonly usage: UsageService,
    @Inject('FEEDBACK_FRAME_PACE_MS') private readonly paceMs: number = FEEDBACK_FRAME_PACE_MS,
  ) {}

  async add(user: AuthUser, input: FeedbackInput, voice: Buffer | null): Promise<FeedbackResult> {
    if (voice && (voice.length === 0 || voice.length > FEEDBACK_VOICE_MAX_BYTES || voice.length % 2))
      bad('voice must be 16 kHz mono 16-bit PCM, at most 30 seconds');
    const seconds = voice ? Math.round((voice.length / (DICTATION_SAMPLE_RATE * 2)) * 10) / 10 : null;
    const heard = voice ? await this.transcribe(voice) : { status: 'none' as const, text: null };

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

    if (voice && seconds !== null && heard.status !== 'failed') {
      await this.usage.record(
        user.id,
        `stt.${this.speech.name}`,
        { feedbackId: row.id, seconds },
        { units: seconds, unitType: 'audio_seconds', costInr: sttCostInr(seconds) },
      );
    }
    logger.info(
      { feedbackId: row.id, screen: input.screen, voice: heard.status, seconds, typed: !!input.note },
      'feedback saved',
    );
    return { id: row.id, voiceStatus: heard.status, transcript: heard.text };
  }

  private async transcribe(pcm: Buffer): Promise<{ status: FeedbackVoiceStatus; text: string | null }> {
    if (!this.speech.available) return { status: 'failed', text: null };
    const finals: string[] = [];
    let failed: string | null = null;
    try {
      const session = await this.speech.open({
        partial: () => undefined,
        final: (text) => {
          if (text) finals.push(text);
        },
        failed: (code) => {
          failed = code;
        },
      });
      const work = (async () => {
        for (let at = 0; at < pcm.length && !failed; at += FRAME_BYTES) {
          session.send(pcm.subarray(at, at + FRAME_BYTES));
          if (this.paceMs) await new Promise((r) => setTimeout(r, this.paceMs));
        }
        await session.finish();
      })();
      let timer: NodeJS.Timeout | undefined;
      const timedOut = await Promise.race([
        work.then(() => false),
        new Promise<boolean>((r) => {
          timer = setTimeout(() => r(true), TRANSCRIBE_TIMEOUT_MS);
        }),
      ]);
      clearTimeout(timer);
      if (timedOut) {
        session.abort();
        failed = 'timeout';
      }
    } catch (err) {
      failed = err instanceof Error ? err.message.slice(0, 40) : 'connect_failed';
    }
    if (failed && !finals.length) {
      logger.warn({ engine: this.speech.name, code: failed }, 'feedback voice not transcribed');
      return { status: 'failed', text: null };
    }
    const text = finals.join(' ').trim();
    return text ? { status: 'done', text } : { status: 'empty', text: null };
  }
}
