import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { File, Paths } from 'expo-file-system';
import { FEEDBACK_NOTE_MAX, type FeedbackResult } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import { env } from '../config/env';
import { askMicPermission, nativeRecorder, recorderAvailable, recorderBusy } from '../dictation/pcm-recorder';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { appVersionLabel, joinPcm, MAX_VOICE_CHUNKS, voiceClock } from './feedback-voice';

type Phase = 'edit' | 'recording' | 'sending' | 'sent';

/**
 * DIG-78: feedback from any screen. A typed note, a voice note of up to 30 s, or both. The voice
 * note is turned into text on the server and the audio is not kept. Only the screen's route is
 * sent with it, never what is on the screen.
 */
export default function FeedbackSheet({ screen, onClose }: { screen: string; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [phase, setPhase] = useState<Phase>('edit');
  const [chunks, setChunks] = useState(0);
  const [hasVoice, setHasVoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FeedbackResult | null>(null);
  const audio = useRef<string[]>([]);
  const rec = useRef<ReturnType<typeof nativeRecorder> | null>(null);

  const stopRecording = () => {
    rec.current?.dispose();
    rec.current = null;
    setHasVoice(audio.current.length > 0);
    setPhase((p) => (p === 'recording' ? 'edit' : p));
  };
  useEffect(() => () => rec.current?.dispose(), []);

  async function startRecording() {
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
          if (audio.current.length >= MAX_VOICE_CHUNKS) stopRecording();
        },
        onInterrupted: () => stopRecording(),
      });
      rec.current = r;
      await r.start();
      setPhase('recording');
    } catch {
      rec.current?.dispose();
      rec.current = null;
      setError('Could not start recording. Type your note instead.');
    }
  }

  function discardVoice() {
    audio.current = [];
    setChunks(0);
    setHasVoice(false);
  }

  async function send() {
    setError(null);
    setPhase('sending');
    let file: File | null = null;
    try {
      if (hasVoice) {
        file = new File(Paths.cache, `feedback-${Date.now()}.pcm`);
        file.create({ overwrite: true });
        await file.write(joinPcm(audio.current));
      }
      const res = await api.sendFeedback({
        screen,
        appVersion: appVersionLabel({
          version: Constants.expoConfig?.version ?? null,
          env: env.appEnv,
          updateId: Updates.updateId ?? null,
        }),
        note: note.trim() || null,
        voice: file ? (file as unknown as Blob) : null,
      });
      setResult(res);
      setPhase('sent');
    } catch (e) {
      setPhase('edit');
      setError(
        e instanceof ApiError && e.status === 0
          ? 'No connection. Your note is still here; try again in a moment.'
          : e instanceof ApiError && e.status < 500
            ? e.message
            : 'Could not send. Try again.',
      );
    } finally {
      try {
        if (file?.exists) file.delete();
      } catch {
        // The cache is cleared by the system anyway.
      }
    }
  }

  const canSend = phase === 'edit' && (note.trim().length > 0 || hasVoice);
  const close = () => {
    stopRecording();
    onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <View style={styles.backdrop}>
        <ScrollView
          style={styles.sheet}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>Feedback</Text>
          {phase === 'sent' && result ? (
            <>
              <Text style={styles.body}>Thank you, the team will see this.</Text>
              {result.voiceStatus === 'done' ? (
                <Text style={styles.heard}>We heard: “{result.transcript}”</Text>
              ) : result.voiceStatus === 'empty' ? (
                <Text style={styles.hint}>The voice note had no words we could hear.</Text>
              ) : result.voiceStatus === 'failed' ? (
                <Text style={styles.hint}>
                  The voice note could not be turned into text; your typed note was saved.
                </Text>
              ) : null}
              <Pressable style={[styles.button, styles.primary]} onPress={onClose} accessibilityRole="button">
                <Text style={styles.primaryText}>Done</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.hint}>
                What worked, what didn&apos;t, or an idea. Please don&apos;t include patient names or details.
                We note which screen you were on ({screen}) and the app version.
              </Text>
              <TextInput
                style={styles.input}
                value={note}
                onChangeText={setNote}
                placeholder="Type here"
                multiline
                maxLength={FEEDBACK_NOTE_MAX}
                editable={phase === 'edit'}
                accessibilityLabel="Feedback note"
              />
              {recorderAvailable ? (
                <View style={styles.voice}>
                  {phase === 'recording' ? (
                    <>
                      <Text style={styles.recording}>● Recording {voiceClock(chunks)}</Text>
                      <Pressable style={styles.button} onPress={stopRecording} accessibilityRole="button">
                        <Text style={styles.buttonText}>Stop</Text>
                      </Pressable>
                    </>
                  ) : hasVoice ? (
                    <>
                      <Text style={styles.body}>Voice note {voiceClock(chunks).split(' of ')[0]}</Text>
                      <Pressable
                        style={styles.button}
                        onPress={discardVoice}
                        disabled={phase !== 'edit'}
                        accessibilityRole="button"
                      >
                        <Text style={styles.buttonText}>Remove</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable
                      style={styles.button}
                      onPress={() => void startRecording()}
                      disabled={phase !== 'edit'}
                      accessibilityRole="button"
                      accessibilityLabel="Record a voice note, up to 30 seconds"
                    >
                      <Text style={styles.buttonText}>🎤 Record a voice note (up to 30 s)</Text>
                    </Pressable>
                  )}
                </View>
              ) : null}
              {error ? (
                <Text style={styles.error} accessibilityRole="alert">
                  {error}
                </Text>
              ) : null}
              <View style={styles.actions}>
                <Pressable
                  style={styles.button}
                  onPress={close}
                  disabled={phase === 'sending'}
                  accessibilityRole="button"
                >
                  <Text style={styles.buttonText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.button, styles.primary, !canSend && styles.disabled]}
                  onPress={() => void send()}
                  disabled={!canSend}
                  accessibilityRole="button"
                >
                  {phase === 'sending' ? (
                    <ActivityIndicator color={colors.onPrimary} />
                  ) : (
                    <Text style={styles.primaryText}>Send</Text>
                  )}
                </Pressable>
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.32)', justifyContent: 'flex-end' },
  sheet: {
    flexGrow: 0,
    maxHeight: '90%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
  },
  content: { padding: spacing.lg, gap: spacing.md },
  title: { ...type.sectionTitle, color: colors.onSurface },
  body: { ...type.body, color: colors.onSurface },
  hint: { ...type.body, color: colors.onSurfaceVariant },
  heard: { ...type.body, color: colors.onSurface, fontStyle: 'italic' },
  input: {
    ...type.body,
    minHeight: 120,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    padding: spacing.sm,
    color: colors.onSurface,
  },
  voice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' },
  recording: { ...type.bodyStrong, color: colors.error },
  error: { ...type.body, color: colors.error },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  button: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { ...type.labelLarge, color: colors.primary },
  primary: { backgroundColor: colors.primary, borderColor: colors.primary, minWidth: 96 },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
  disabled: { opacity: 0.4 },
});
