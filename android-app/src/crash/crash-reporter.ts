import {
  CRASH_NAME_MAX,
  CRASH_REPORTS_MAX,
  scrubCrashText,
  stackFrames,
  type CrashKind,
  type CrashReport,
  type CrashReportBatch,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';

/** Reports kept on the phone at most (oldest dropped), so a crash loop can't fill it. */
export const CRASH_KEEP_MAX = 50;

export interface CrashStore {
  /** Synchronous: a crash may stop the app straight after. */
  load(): CrashReport[];
  save(reports: CrashReport[]): void;
}

export interface CrashContext {
  screen: string;
  appVersion: string;
  sessionId: string;
}

/**
 * DIG-45: keeps crash, error and freeze reports on the phone until they are sent. Everything is
 * scrubbed before it is written (no patient data); sending waits for a signed-in connection.
 */
export class CrashReporter {
  private sending: Promise<void> | null = null;

  constructor(
    private readonly store: CrashStore,
    private readonly send: (batch: CrashReportBatch) => Promise<unknown>,
    private readonly context: () => CrashContext,
    private readonly newId: () => string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  record(kind: CrashKind, error: unknown, extra: { freezeMs?: number } = {}): CrashReport {
    const e = error instanceof Error ? error : null;
    const c = this.context();
    const report: CrashReport = {
      id: this.newId(),
      kind,
      at: this.now().toISOString(),
      sessionId: c.sessionId,
      screen: c.screen.slice(0, 80),
      appVersion: c.appVersion.slice(0, 80),
      name: (e?.name || (kind === 'freeze' ? 'Freeze' : 'Error')).slice(0, CRASH_NAME_MAX),
      message: scrubCrashText(e ? e.message : typeof error === 'string' ? error : ''),
      frames: stackFrames(e?.stack),
      ...(extra.freezeMs === undefined ? {} : { freezeMs: Math.round(extra.freezeMs) }),
    };
    try {
      this.store.save([...this.store.load(), report].slice(-CRASH_KEEP_MAX));
    } catch {
      // Nothing more can be done while crashing.
    }
    return report;
  }

  pending(): number {
    try {
      return this.store.load().length;
    } catch {
      return 0;
    }
  }

  /** Sends what is waiting, a batch at a time. Offline or busy: tries again next time. */
  flush(): Promise<void> {
    this.sending ??= this.doFlush().finally(() => {
      this.sending = null;
    });
    return this.sending;
  }

  private async doFlush(): Promise<void> {
    for (;;) {
      const waiting = this.store.load();
      if (!waiting.length) return;
      const batch = waiting.slice(0, CRASH_REPORTS_MAX);
      try {
        await this.send({ reports: batch });
      } catch (e) {
        // A batch the server refuses as invalid is dropped so it can't block later reports.
        if (!(e instanceof ApiError && e.status === 400)) return;
      }
      const sent = new Set(batch.map((r) => r.id));
      this.store.save(this.store.load().filter((r) => !sent.has(r.id)));
    }
  }
}

/**
 * Freeze watch: a timer that should fire every `tickMs`. If it fires much later while the app is
 * in front, the app wasn't responding for that long.
 */
export function freezeGap(lastTick: number, now: number, tickMs: number): number {
  return Math.max(0, now - lastTick - tickMs);
}

/** A new app session when opened, or when back after this long in the background. */
export const SESSION_GAP_MS = 30 * 60 * 1000;
