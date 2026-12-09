import { PermissionsAndroid } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { DICTATION_CHUNK_MS, DICTATION_SAMPLE_RATE } from '@swasthyaiq/shared';
import type { Recorder } from './dictation-session';

/**
 * The local native module (modules/pcm-recorder, DIG-56): 16 kHz mono PCM in 100 ms chunks.
 * Optional, so an app build without it (an older APK) shows "update the app" instead of crashing.
 */
interface PcmEvents {
  onChunk: (e: { data: string; level: number }) => void;
  onInterrupted: (e: { reason: string }) => void;
}

interface PcmRecorderNative {
  start(sampleRate: number, chunkMs: number): Promise<void>;
  stop(): Promise<void>;
  isRecording(): boolean;
  addListener<E extends keyof PcmEvents>(event: E, listener: PcmEvents[E]): { remove(): void };
}

const native = requireOptionalNativeModule<PcmRecorderNative>('PcmRecorder');

/** False on an app build made before dictation (DIG-56): the doctor needs the new APK. */
export const recorderAvailable = native !== null;

/** True while something (a dictation) is already recording: there is one microphone. */
export function recorderBusy(): boolean {
  return native?.isRecording() ?? false;
}

/** Asks for the microphone on first use, with the reason. */
export async function askMicPermission(): Promise<boolean> {
  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(permission)) return true;
  const res = await PermissionsAndroid.request(permission, {
    title: 'Use the microphone?',
    message:
      'SwasthyaIQ records your voice only while you dictate or record a feedback note. ' +
      'The audio is sent securely for transcription and is not kept.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  return res === PermissionsAndroid.RESULTS.GRANTED;
}

export type InterruptReason = 'focus_loss' | 'silenced' | 'error';

/** A Recorder for DictationSession that forwards chunks and interruptions. */
export function nativeRecorder(handlers: {
  onChunk: (audio: string, level: number) => void;
  onInterrupted: (reason: InterruptReason) => void;
}): Recorder & { dispose(): void } {
  if (!native) throw new Error('recorder_unavailable');
  const subs = [
    native.addListener('onChunk', (e) => handlers.onChunk(e.data, e.level)),
    native.addListener('onInterrupted', (e) =>
      handlers.onInterrupted(e.reason === 'focus_loss' || e.reason === 'silenced' ? e.reason : 'error'),
    ),
  ];
  return {
    start: () => native.start(DICTATION_SAMPLE_RATE, DICTATION_CHUNK_MS),
    stop: () => native.stop(),
    dispose: () => {
      for (const s of subs) s.remove();
      void native.stop();
    },
  };
}
