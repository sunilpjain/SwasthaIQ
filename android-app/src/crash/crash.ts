import { AppState } from 'react-native';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Updates from 'expo-updates';
import { File, Paths } from 'expo-file-system';
import { FREEZE_MS, type CrashReport } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import { env } from '../config/env';
import { appVersionLabel } from '../feedback/feedback-voice';
import { track } from '../usage/usage';
import { CrashReporter, freezeGap, SESSION_GAP_MS } from './crash-reporter';

/**
 * DIG-45: the app's crash reporting (our own, kept in India). Installed once when the app starts;
 * reports wait in the app's document folder until a signed-in connection sends them.
 */

const file = () => new File(Paths.document, 'crash-reports.json');
let screen = '/';
let sessionId: string = Crypto.randomUUID();

export const crashReporter = new CrashReporter(
  {
    load() {
      try {
        const f = file();
        const list: unknown = f.exists ? JSON.parse(f.textSync()) : [];
        return Array.isArray(list) ? (list as CrashReport[]) : [];
      } catch {
        return []; // a damaged file is started again
      }
    },
    save(reports) {
      const f = file();
      if (!f.exists) f.create();
      f.writeSync(JSON.stringify(reports));
    },
  },
  // The api is read on each call: SessionProvider loads before this file is used.
  (batch) => api.sendCrashReports(batch),
  () => ({
    screen,
    sessionId,
    appVersion: appVersionLabel({
      version: Constants.expoConfig?.version ?? null,
      env: env.appEnv,
      updateId: Updates.updateId ?? null,
    }),
  }),
  () => Crypto.randomUUID(),
);

/** The route on screen, for reports (set by the root layout). */
export function setCrashScreen(path: string): void {
  screen = path || '/';
}

interface ErrorUtilsLike {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}
interface HermesLike {
  enablePromiseRejectionTracker?: (o: {
    allRejections: boolean;
    onUnhandled: (id: number, error: unknown) => void;
  }) => void;
}

let installed = false;

/** Catches crashes, unhandled errors and freezes, and counts app sessions. Safe to call twice. */
export function installCrashReporting(): void {
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as { ErrorUtils?: ErrorUtilsLike; HermesInternal?: HermesLike };

  // Crashes: record first (synchronously), then let React Native do what it always does.
  const previous = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((error, isFatal) => {
    crashReporter.record(isFatal ? 'crash' : 'error', error);
    previous?.(error, isFatal);
  });

  // Unhandled promise rejections: the app survives them, but they are bugs.
  if (!__DEV__) {
    g.HermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (_id, error) => {
        crashReporter.record('error', error);
      },
    });
  }

  // Freezes: a 1-second timer that fires late while the app is in front.
  const TICK = 1000;
  let last = Date.now();
  let active = AppState.currentState === 'active';
  let backgroundAt: number | null = null;
  setInterval(() => {
    const now = Date.now();
    const gap = freezeGap(last, now, TICK);
    if (active && gap >= FREEZE_MS) crashReporter.record('freeze', null, { freezeMs: gap });
    last = now;
  }, TICK);

  // Sessions, for the crash-free rate: one per start, and a new one after 30 minutes away.
  track({ type: 'app.session' });
  AppState.addEventListener('change', (s) => {
    const now = Date.now();
    if (s === 'active') {
      if (backgroundAt !== null && now - backgroundAt >= SESSION_GAP_MS) {
        sessionId = Crypto.randomUUID();
        track({ type: 'app.session' });
      }
      backgroundAt = null;
      last = now; // time in the background is not a freeze
      active = true;
      void crashReporter.flush();
    } else {
      if (backgroundAt === null) backgroundAt = now;
      active = false;
    }
  });
}

/** Sends waiting reports while signed in: now, every minute and when the app comes back. */
export function startCrashUploads(): () => void {
  void crashReporter.flush();
  const timer = setInterval(() => void crashReporter.flush(), 60_000);
  return () => clearInterval(timer);
}
