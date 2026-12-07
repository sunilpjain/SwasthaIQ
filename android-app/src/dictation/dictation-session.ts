import {
  DICTATION_CHUNK_MS,
  type DictationErrorCode,
  type DictationSection,
  type DictationSegment,
  type DictationServerEvent,
} from '@swasthyaiq/shared';

/**
 * One live dictation on the phone (DIG-56). Records 100 ms PCM chunks, streams them over the
 * authenticated /ws socket and keeps the transcript as it arrives.
 *
 * - The doctor can speak straight away: chunks wait in memory until the socket is ready.
 * - A dropped connection doesn't stop the recording: chunks wait (up to MAX_BUFFER_CHUNKS) while it
 *   reconnects, then the dictation continues on the server with the transcript so far.
 * - Pause ends the speech session on the server (no billing while paused); Resume continues.
 * - Nothing here is written to storage, and no transcript text is logged.
 */

export type DictationPhase = 'idle' | 'recording' | 'paused' | 'stopping' | 'stopped' | 'failed';
export type Connection = 'connecting' | 'online' | 'offline';

export interface DictationView {
  phase: DictationPhase;
  connection: Connection;
  dictationId: string | null;
  segments: DictationSegment[];
  /** The utterance being spoken now. */
  partial: string;
  /** Seconds recorded on this phone, this dictation. */
  seconds: number;
  /** Recent levels (0–1), oldest first, for the waveform. */
  levels: number[];
  /** Why recording paused or stopped, for the doctor. No patient data. */
  notice: string | null;
  /** Set when the dictation can't go on. */
  errorCode: DictationErrorCode | 'mic_failed' | 'signed_out' | null;
}

export interface SocketLike {
  send(data: string): void;
  close(): void;
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

export interface Recorder {
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface DictationDeps {
  wsUrl: string;
  getToken: () => Promise<string | null>;
  openSocket: (url: string, token: string) => SocketLike;
  recorder: Recorder;
  /**
   * Makes sure the visit exists on the server before each connection (a consult with nothing typed
   * yet has not been saved). False (e.g. offline) means try again later, like a dropped connection.
   */
  ensureVisit?: () => Promise<boolean>;
  /** Keeps the idle lock away while the doctor talks. */
  onActivity?: () => void;
  /** DIG-60: the consult page the dictation is made on (Consult when not given). */
  section?: DictationSection;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

const OPEN = 1;
/** 3 minutes of audio waiting for the network; after that, recording pauses. */
export const MAX_BUFFER_CHUNKS = (3 * 60 * 1000) / DICTATION_CHUNK_MS;
const LEVELS = 32;
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000];
const ACTIVITY_EVERY_CHUNKS = 50;
/** Repeated 4401s mean the session is gone, not just an expired token. */
const MAX_AUTH_FAILURES = 3;
const WS_CLOSE_UNAUTHORISED = 4401;
const WS_CLOSE_FORBIDDEN = 4403;

const FATAL_MESSAGES: Partial<Record<DictationErrorCode, string>> = {
  not_configured: 'Dictation is not available on this server. Type the note instead.',
  visit_signed: 'This visit is signed, so it can’t be dictated into.',
  not_your_visit: 'Only the visit’s doctor can dictate into it.',
  not_found: 'This consult isn’t saved on the server yet. Wait for “Saved”, then try again.',
  too_long: 'Dictation reached its 20-minute limit and was stopped. Start a new one to go on.',
};

export class DictationSession {
  private v: DictationView = {
    phase: 'idle',
    connection: 'offline',
    dictationId: null,
    segments: [],
    partial: '',
    seconds: 0,
    levels: [],
    notice: null,
    errorCode: null,
  };
  private listeners = new Set<(v: DictationView) => void>();
  private socket: SocketLike | null = null;
  /** Between connect() and the socket being created (saving the visit, fetching the token). */
  private connecting = false;
  /** The server has answered "started" on this socket. */
  private ready = false;
  private buffer: string[] = [];
  private attempt = 0;
  private authFailures = 0;
  private reconnectTimer: unknown = null;
  private chunks = 0;
  private disposed = false;
  private readonly setT: (fn: () => void, ms: number) => unknown;
  private readonly clearT: (h: unknown) => void;

  constructor(
    private readonly visitId: string,
    private readonly deps: DictationDeps,
  ) {
    this.setT = deps.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearT = deps.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get view(): DictationView {
    return this.v;
  }

  subscribe(fn: (v: DictationView) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Starts recording and connecting. The recorder's permission is the caller's job. */
  async start(): Promise<void> {
    if (this.v.phase !== 'idle') return;
    this.set({ phase: 'recording', notice: null, errorCode: null });
    if (!(await this.startMic())) return;
    this.connect();
  }

  async pause(notice: string | null = null): Promise<void> {
    if (this.v.phase !== 'recording') return;
    await this.deps.recorder.stop().catch(() => undefined);
    this.set({ phase: 'paused', notice, partial: '' });
    this.flush();
    if (this.ready) this.sendRaw({ event: 'dictation.pause', data: {} });
  }

  async resume(): Promise<void> {
    if (this.v.phase !== 'paused') return;
    this.set({ phase: 'recording', notice: null, errorCode: null });
    if (!(await this.startMic())) return;
    // A new engine run on the server (also after an engine failure).
    if (this.socket?.readyState === OPEN && this.ready) this.sendStart();
    else this.connect();
  }

  async stop(): Promise<void> {
    if (this.v.phase !== 'recording' && this.v.phase !== 'paused') return;
    if (this.v.phase === 'recording') await this.deps.recorder.stop().catch(() => undefined);
    this.set({ phase: 'stopping', partial: '' });
    if (!this.v.dictationId && !this.buffer.length) {
      // Nothing reached the server and nothing waits: just end.
      this.finish('stopped');
      return;
    }
    this.flush();
    if (this.ready) this.sendRaw({ event: 'dictation.stop', data: {} });
    else this.connect();
  }

  /** The screen is closing: stop the mic and the socket. The dictation stays open on the server. */
  dispose(): void {
    this.disposed = true;
    void this.deps.recorder.stop().catch(() => undefined);
    if (this.reconnectTimer) this.clearT(this.reconnectTimer);
    this.closeSocket();
    this.listeners.clear();
  }

  /** A chunk from the microphone (base64 PCM) with its level. */
  onChunk(audio: string, level: number): void {
    if (this.v.phase !== 'recording') return;
    this.chunks += 1;
    if (this.chunks % ACTIVITY_EVERY_CHUNKS === 0) this.deps.onActivity?.();
    const levels = [...this.v.levels, level].slice(-LEVELS);
    this.set({ seconds: Math.round((this.v.seconds + DICTATION_CHUNK_MS / 1000) * 10) / 10, levels });
    if (this.ready && !this.buffer.length) {
      this.sendRaw({ event: 'dictation.audio', data: { audio } });
      return;
    }
    this.buffer.push(audio);
    if (this.buffer.length >= MAX_BUFFER_CHUNKS) {
      void this.pause(
        'No connection for 3 minutes, so recording paused. What you said is kept on this phone.',
      );
    }
  }

  /** The microphone stopped on its own (a call, another app, the screen locked). */
  onInterrupted(reason: 'focus_loss' | 'silenced' | 'background' | 'error'): void {
    if (this.v.phase !== 'recording') return;
    const notice =
      reason === 'background'
        ? 'Paused when the screen locked or you left the app. Tap Resume to go on.'
        : reason === 'error'
          ? 'The microphone stopped. Tap Resume to go on.'
          : 'Paused for a call or another app using the microphone. Tap Resume to go on.';
    void this.pause(notice);
  }

  // ---------------------------------------------------------------- internals

  private async startMic(): Promise<boolean> {
    try {
      await this.deps.recorder.start();
      return true;
    } catch {
      this.set({
        phase: this.v.dictationId ? 'paused' : 'failed',
        errorCode: 'mic_failed',
        notice: 'The microphone could not start. Close other apps using it and try again.',
      });
      return false;
    }
  }

  private connect(): void {
    if (this.disposed || this.socket || this.connecting) return;
    this.connecting = true;
    this.set({ connection: 'connecting' });
    void this.open().finally(() => {
      this.connecting = false;
    });
  }

  private async open(): Promise<void> {
    const visitSaved = this.deps.ensureVisit ? await this.deps.ensureVisit().catch(() => false) : true;
    if (this.disposed || this.socket || this.ended()) return;
    if (!visitSaved) {
      this.retryLater();
      return;
    }
    const token = await this.deps.getToken().catch(() => null);
    if (this.disposed || this.socket || this.ended()) return;
    if (!token) {
      this.fail('signed_out', 'You were signed out. Sign in again; the transcript so far is saved.');
      return;
    }
    const ws = this.deps.openSocket(this.deps.wsUrl, token);
    this.socket = ws;
    this.ready = false;
    ws.onmessage = (e) => this.onMessage(ws, e.data);
    ws.onclose = (e) => this.onClose(ws, e.code);
    ws.onerror = () => undefined; // onclose follows
  }

  private ended(): boolean {
    return this.v.phase === 'stopped' || this.v.phase === 'failed' || this.v.phase === 'idle';
  }

  /** Not connected: wait and try again (a paused dictation waits for Resume or Stop instead). */
  private retryLater(): void {
    this.set({ connection: 'offline' });
    if (this.v.phase === 'paused' && !this.buffer.length) return;
    const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)] ?? 8000;
    this.attempt += 1;
    this.reconnectTimer = this.setT(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private onMessage(ws: SocketLike, raw: unknown): void {
    if (ws !== this.socket || typeof raw !== 'string') return;
    let m: { event: string; data: unknown };
    try {
      m = JSON.parse(raw) as { event: string; data: unknown };
    } catch {
      return;
    }
    if (m.event === 'ready') {
      this.attempt = 0;
      this.authFailures = 0;
      this.set({ connection: 'online' });
      this.sendStart();
      return;
    }
    const msg = m as DictationServerEvent;
    switch (msg.event) {
      case 'dictation.started': {
        this.ready = true;
        const known = new Map(msg.data.segments.map((s) => [s.seq, s]));
        for (const s of this.v.segments) if (!known.has(s.seq)) known.set(s.seq, s);
        this.set({
          dictationId: msg.data.dictationId,
          segments: [...known.values()].sort((a, b) => a.seq - b.seq),
        });
        this.flush();
        if (this.v.phase === 'paused') this.sendRaw({ event: 'dictation.pause', data: {} });
        if (this.v.phase === 'stopping') this.sendRaw({ event: 'dictation.stop', data: {} });
        return;
      }
      case 'dictation.partial':
        if (this.v.phase === 'recording') this.set({ partial: msg.data.text });
        return;
      case 'dictation.final': {
        const seg: DictationSegment = { seq: msg.data.seq, text: msg.data.text, language: msg.data.language };
        if (this.v.segments.some((s) => s.seq === seg.seq)) return;
        this.set({ segments: [...this.v.segments, seg].sort((a, b) => a.seq - b.seq), partial: '' });
        return;
      }
      case 'dictation.paused':
        return;
      case 'dictation.stopped':
        this.finish('stopped');
        return;
      case 'dictation.error':
        this.onServerError(msg.data.code, msg.data.fatal);
        return;
    }
  }

  private onServerError(code: DictationErrorCode, fatal: boolean): void {
    if (code === 'engine_failed') {
      // The run ended on the server; anything still buffered was refused.
      this.buffer = [];
      if (this.v.phase === 'recording') {
        void this.pause(
          'The speech service stopped. What was transcribed is saved. Tap Resume to try again.',
        );
      }
      this.ready = false;
      return;
    }
    if (code === 'not_started' || code === 'invalid_input') return; // follows another error
    if (code === 'too_long') {
      void this.deps.recorder.stop().catch(() => undefined);
      this.finish('stopped', FATAL_MESSAGES.too_long ?? null);
      return;
    }
    if (fatal) this.fail(code, FATAL_MESSAGES[code] ?? 'Dictation stopped. Type the note instead.');
  }

  private onClose(ws: SocketLike, code: number): void {
    if (ws !== this.socket) return;
    this.socket = null;
    this.ready = false;
    if (this.disposed || this.ended()) {
      this.set({ connection: 'offline' });
      return;
    }
    if (code === WS_CLOSE_FORBIDDEN) {
      this.fail('not_your_visit', 'Only doctors can dictate.');
      return;
    }
    if (code === WS_CLOSE_UNAUTHORISED && ++this.authFailures >= MAX_AUTH_FAILURES) {
      this.fail('signed_out', 'You were signed out. Sign in again; the transcript so far is saved.');
      return;
    }
    this.retryLater();
  }

  private sendStart(): void {
    this.ready = false;
    this.sendRaw({
      event: 'dictation.start',
      data: {
        visitId: this.visitId,
        ...(this.v.dictationId
          ? { dictationId: this.v.dictationId }
          : this.deps.section
            ? { section: this.deps.section }
            : {}),
      },
    });
  }

  private flush(): void {
    if (!this.ready) return;
    const pending = this.buffer;
    this.buffer = [];
    for (const audio of pending) this.sendRaw({ event: 'dictation.audio', data: { audio } });
  }

  private sendRaw(msg: { event: string; data: unknown }): void {
    if (this.socket?.readyState === OPEN) this.socket.send(JSON.stringify(msg));
  }

  private finish(phase: 'stopped', notice: string | null = null): void {
    this.buffer = [];
    this.set({ phase, partial: '', notice: notice ?? this.v.notice });
    this.closeSocket();
  }

  private fail(code: NonNullable<DictationView['errorCode']>, notice: string): void {
    void this.deps.recorder.stop().catch(() => undefined);
    this.buffer = [];
    this.set({ phase: 'failed', errorCode: code, notice, partial: '' });
    this.closeSocket();
  }

  private closeSocket(): void {
    const ws = this.socket;
    this.socket = null;
    this.ready = false;
    if (ws) {
      ws.onclose = null;
      ws.onmessage = null;
      ws.close();
    }
    this.set({ connection: 'offline' });
  }

  private set(p: Partial<DictationView>): void {
    this.v = { ...this.v, ...p };
    for (const fn of this.listeners) fn(this.v);
  }
}
