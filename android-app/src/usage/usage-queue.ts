import type { AppEvent, AppEventBatch } from '@swasthyaiq/shared';

/**
 * DIG-42: the app's usage events, batched and sent in the background. Best effort: they never
 * block the doctor, a failed batch is retried a few times and then dropped, and the queue is
 * wiped on sign-out. Events carry ids, numbers and fixed labels only.
 */
export const FLUSH_MS = 15_000;
const BATCH = 50;
const MAX_QUEUE = 500;
const MAX_TRIES = 3;

type Send = (batch: AppEventBatch) => Promise<unknown>;

export class UsageQueue {
  private queue: AppEvent[] = [];
  private tries = 0;
  private sending: Promise<void> | null = null;

  constructor(
    private readonly send: Send,
    private readonly now: () => Date = () => new Date(),
  ) {}

  track(e: Omit<AppEvent, 'at'>): void {
    this.queue.push({ ...e, at: this.now().toISOString() });
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
  }

  get pending(): number {
    return this.queue.length;
  }

  flush(): Promise<void> {
    if (this.sending || !this.queue.length) return this.sending ?? Promise.resolve();
    const batch = this.queue.slice(0, BATCH);
    this.sending = this.send({ events: batch })
      .then(() => {
        this.queue.splice(0, batch.length);
        this.tries = 0;
      })
      .catch(() => {
        this.tries += 1;
        if (this.tries >= MAX_TRIES) {
          this.queue.splice(0, batch.length); // metrics are not worth holding forever
          this.tries = 0;
        }
      })
      .finally(() => {
        this.sending = null;
      });
    return this.sending;
  }

  clear(): void {
    this.queue = [];
    this.tries = 0;
  }
}

/** Seconds between two ISO times or Dates, rounded to 0.1, never negative. */
export function secondsBetween(from: Date, to: Date): number {
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 100) / 10);
}
