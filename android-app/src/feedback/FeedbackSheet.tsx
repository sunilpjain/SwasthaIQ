import { useState } from 'react';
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
import { FEEDBACK_NOTE_MAX, type FeedbackResult } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import { env } from '../config/env';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { appVersionLabel } from './feedback-voice';
import { useVoiceNote } from './useVoiceNote';
import VoiceNoteControl from './VoiceNoteControl';

/** Words for a failed send; the note stays on screen. */
export function feedbackError(e: unknown): string {
  return e instanceof ApiError && e.status === 0
    ? 'No connection. Your note is still here; try again in a moment.'
    : e instanceof ApiError && e.status < 500
      ? e.message
      : 'Could not send. Try again.';
}

/**
 * DIG-78: feedback from any screen. A typed note, a voice note of up to 30 s, or both. The voice
 * note is turned into text on the server and the audio is not kept. Only the screen's route is
 * sent with it, never what is on the screen.
 */
export default function FeedbackSheet({ screen, onClose }: { screen: string; onClose: () => void }) {
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<FeedbackResult | null>(null);
  const voice = useVoiceNote();
  const error = voice.error;

  async function send() {
    voice.setError(null);
    setSending(true);
    try {
      const res = await voice.withFile((file) =>
        api.sendFeedback({
          screen,
          appVersion: appVersionLabel({
            version: Constants.expoConfig?.version ?? null,
            env: env.appEnv,
            updateId: Updates.updateId ?? null,
          }),
          note: note.trim() || null,
          voice: file,
        }),
      );
      setResult(res);
    } catch (e) {
      voice.setError(feedbackError(e));
    } finally {
      setSending(false);
    }
  }

  const phase = result ? 'sent' : sending ? 'sending' : voice.recording ? 'recording' : 'edit';
  const canSend = phase === 'edit' && (note.trim().length > 0 || voice.hasVoice);
  const close = () => {
    voice.stop();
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
              <VoiceNoteControl voice={voice} disabled={phase !== 'edit'} />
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
