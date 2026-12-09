import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  DICTATION_SAMPLE_RATE,
  FEEDBACK_VOICE_MAX_BYTES,
  type FeedbackVoiceStatus,
} from '@swasthyaiq/shared';
import { SPEECH_ENGINE, type SpeechEngine } from '../dictation/speech-engine';
import { logger } from '../logging/logger';
import { sttCostInr } from '../usage/ai-cost';
import { UsageService } from '../usage/usage.service';

/** Sarvam takes at most 0.5 s of audio per frame (DIG-57). */
const FRAME_BYTES = DICTATION_SAMPLE_RATE; // 0.5 s of 16-bit mono
/** Pause between frames: about 5× faster than speech, which Sarvam's realtime socket accepts. */
export const FEEDBACK_FRAME_PACE_MS = 100;
const TRANSCRIBE_TIMEOUT_MS = 25_000;

export interface VoiceNoteRead {
  status: FeedbackVoiceStatus;
  text: string | null;
  seconds: number | null;
}

/**
 * DIG-78/92: a short voice note (16 kHz mono PCM, at most 30 s) turned into text with the
 * dictation speech engine. The audio is never stored; the text is never logged.
 */
@Injectable()
export class VoiceNoteService {
  constructor(
    @Inject(SPEECH_ENGINE) private readonly speech: SpeechEngine,
    private readonly usage: UsageService,
    @Inject('FEEDBACK_FRAME_PACE_MS') private readonly paceMs: number = FEEDBACK_FRAME_PACE_MS,
  ) {}

  /** No voice gives status none. Refuses audio that isn't 16-bit PCM or is too long. */
  async read(voice: Buffer | null): Promise<VoiceNoteRead> {
    if (!voice) return { status: 'none', text: null, seconds: null };
    if (voice.length === 0 || voice.length > FEEDBACK_VOICE_MAX_BYTES || voice.length % 2)
      throw new BadRequestException({
        code: 'invalid_body',
        message: 'voice must be 16 kHz mono 16-bit PCM, at most 30 seconds',
      });
    const seconds = Math.round((voice.length / (DICTATION_SAMPLE_RATE * 2)) * 10) / 10;
    return { ...(await this.transcribe(voice)), seconds };
  }

  /** Speech minutes for the Cost view (DIG-77); nothing when there was no voice or it failed. */
  async recordUsage(userId: string, r: VoiceNoteRead, meta: Record<string, string>): Promise<void> {
    if (r.seconds === null || r.status === 'none' || r.status === 'failed') return;
    await this.usage.record(
      userId,
      `stt.${this.speech.name}`,
      { ...meta, seconds: r.seconds },
      { units: r.seconds, unitType: 'audio_seconds', costInr: sttCostInr(r.seconds) },
    );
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
