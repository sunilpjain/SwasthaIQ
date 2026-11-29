import { AppState } from 'react-native';
import type { AppEvent } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import { FLUSH_MS, secondsBetween, UsageQueue } from './usage-queue';

/** The app's one usage queue (DIG-42). */
export const usage = new UsageQueue((batch) => api.sendUsageEvents(batch));

let timer: ReturnType<typeof setInterval> | null = null;

/** Starts the background flush (every 15 s and when the app goes to the background). */
export function startUsage(): () => void {
  if (!timer) timer = setInterval(() => void usage.flush(), FLUSH_MS);
  const sub = AppState.addEventListener('change', (s) => {
    if (s !== 'active') void usage.flush();
  });
  return () => {
    sub.remove();
    if (timer) clearInterval(timer);
    timer = null;
  };
}

export function track(e: Omit<AppEvent, 'at'>): void {
  usage.track(e);
}

/** When each visit's consult screen first opened, and its first Rx line was added (this run). */
const consultStarted = new Map<string, Date>();
const firstRxAt = new Map<string, Date>();

export function markConsultStart(visitId: string): void {
  if (!consultStarted.has(visitId)) consultStarted.set(visitId, new Date());
}

export function markRxStart(visitId: string, lines: number): void {
  if (lines > 0 && !firstRxAt.has(visitId)) firstRxAt.set(visitId, new Date());
}

export function sinceConsultStart(visitId: string): number | undefined {
  const s = consultStarted.get(visitId);
  return s ? secondsBetween(s, new Date()) : undefined;
}

export function sinceRxStart(visitId: string): number | undefined {
  const s = firstRxAt.get(visitId);
  return s ? secondsBetween(s, new Date()) : undefined;
}

/** Sign-out wipe. */
export function clearUsage(): void {
  usage.clear();
  consultStarted.clear();
  firstRxAt.clear();
}
