/**
 * A streaming speech-to-text engine (DIG-57). Sarvam in production; DIG-58 adds Amazon Transcribe
 * as a comparison engine behind the admin switch. Tests use a fake.
 */

export interface SpeechCallbacks {
  /** The utterance being spoken, so far. */
  partial(text: string, language: string | null): void;
  /** A finished utterance. */
  final(text: string, language: string | null): void;
  /** The session failed and is closed. `code` is a fixed label, never engine text. */
  failed(code: string): void;
}

export interface SpeechSession {
  /** 16 kHz mono 16-bit little-endian PCM. */
  send(pcm: Buffer): void;
  /** Flushes the last utterance and closes. Resolves once its final has arrived (or on timeout). */
  finish(): Promise<void>;
  /** Closes straight away, dropping anything not yet final. */
  abort(): void;
}

export interface SpeechEngine {
  /** Stored with each dictation, e.g. "sarvam". */
  readonly name: string;
  readonly available: boolean;
  /** Opens one streaming session. Rejects with a fixed-label Error when it can't connect. */
  open(cb: SpeechCallbacks): Promise<SpeechSession>;
}

export const SPEECH_ENGINE = Symbol('SPEECH_ENGINE');

/** No key configured (local runs): dictation answers "not available on this server". */
export class UnavailableSpeechEngine implements SpeechEngine {
  readonly name = 'none';
  readonly available = false;
  open(): Promise<SpeechSession> {
    return Promise.reject(new Error('not_configured'));
  }
}
