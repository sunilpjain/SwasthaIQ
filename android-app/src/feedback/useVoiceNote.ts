import { useCallback, useEffect, useRef, useState } from 'react';
import { File, Paths } from 'expo-file-system';
import { askMicPermission, nativeRecorder, recorderAvailable, recorderBusy } from '../dictation/pcm-recorder';
import { joinPcm, MAX_VOICE_CHUNKS } from './feedback-voice';

/**
 * DIG-78/92: a voice note of up to 30 s with the dictation recorder. The audio stays in memory
 * and, while sending, in one cache file that is deleted straight after.
 */
export function useVoiceNote() {
  const [recording, setRecording] = useState(false);
  const [chunks, setChunks] = useState(0);
  const [hasVoice, setHasVoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<string[]>([]);
  const rec = useRef<ReturnType<typeof nativeRecorder> | null>(null);

  const stop = useCallback(() => {
    rec.current?.dispose();
    rec.current = null;
    setRecording(false);
    setHasVoice(audio.current.length > 0);
  }, []);
  useEffect(() => () => rec.current?.dispose(), []);

  const start = useCallback(async () => {
    setError(null);
    if (recorderBusy()) return setError('The microphone is in use by a dictation. Stop it first.');
    if (!(await askMicPermission()))
      return setError('The microphone is off for SwasthyaIQ. Type your note instead.');
    audio.current = [];
    setChunks(0);
    setHasVoice(false);
    try {
      const r = nativeRecorder({
        onChunk: (data) => {
          audio.current.push(data);
          setChunks(audio.current.length);
          if (audio.current.length >= MAX_VOICE_CHUNKS) stop();
        },
        onInterrupted: () => stop(),
      });
      rec.current = r;
      await r.start();
      setRecording(true);
    } catch {
      rec.current?.dispose();
      rec.current = null;
      setError('Could not start recording. Type your note instead.');
    }
  }, [stop]);

  const discard = useCallback(() => {
    audio.current = [];
    setChunks(0);
    setHasVoice(false);
  }, []);

  /** Runs `send` with the voice note as a file (or null), then deletes the file. */
  const withFile = useCallback(
    async <T>(send: (voice: Blob | null) => Promise<T>): Promise<T> => {
      let file: File | null = null;
      try {
        if (hasVoice) {
          file = new File(Paths.cache, `voice-note-${Date.now()}.pcm`);
          file.create({ overwrite: true });
          await file.write(joinPcm(audio.current));
        }
        return await send(file ? (file as unknown as Blob) : null);
      } finally {
        try {
          if (file?.exists) file.delete();
        } catch {
          // The cache is cleared by the system anyway.
        }
      }
    },
    [hasVoice],
  );

  return {
    available: recorderAvailable,
    recording,
    chunks,
    hasVoice,
    error,
    setError,
    start,
    stop,
    discard,
    withFile,
  };
}
