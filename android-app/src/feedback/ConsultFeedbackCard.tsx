import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  CONSULT_FEEDBACK_AREAS,
  CONSULT_FEEDBACK_AREA_LABEL,
  FEEDBACK_NOTE_MAX,
  type ConsultFeedbackArea,
  type ConsultFeedbackOutcome,
  type ConsultFeedbackResult,
} from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { feedbackError } from './FeedbackSheet';
import { toggleArea } from './feedback-voice';
import { useVoiceNote } from './useVoiceNote';
import VoiceNoteControl from './VoiceNoteControl';

/**
 * DIG-92 (wireframe 8b): optional prototype feedback right after Sign & save. One tap for
 * "Everything worked"; otherwise what didn't work and a note. Skip never blocks the next patient.
 */
export default function ConsultFeedbackCard({ visitId }: { visitId: string }) {
  const [choice, setChoice] = useState<ConsultFeedbackOutcome | null>(null);
  const [areas, setAreas] = useState<ConsultFeedbackArea[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [sent, setSent] = useState<ConsultFeedbackResult | null>(null);
  const voice = useVoiceNote();

  async function send(outcome: ConsultFeedbackOutcome) {
    voice.setError(null);
    setSending(true);
    try {
      const res = await voice.withFile((file) =>
        api.sendConsultFeedback(visitId, {
          outcome,
          areas: outcome === 'worked' ? [] : areas,
          note: outcome === 'worked' ? null : note.trim() || null,
          voice: outcome === 'worked' ? null : file,
        }),
      );
      setSent(res);
    } catch (e) {
      voice.setError(feedbackError(e));
    } finally {
      setSending(false);
    }
  }

  if (skipped) return null;
  if (sent) {
    return (
      <View style={styles.card} accessibilityRole="summary">
        <Text style={styles.title}>Thank you</Text>
        <Text style={styles.body}>
          {sent.outcome === 'worked'
            ? 'Noted: everything worked.'
            : `Noted: ${sent.areas.map((a) => CONSULT_FEEDBACK_AREA_LABEL[a]).join(', ')}.`}
        </Text>
        {sent.voiceStatus === 'done' ? <Text style={styles.heard}>We heard: “{sent.transcript}”</Text> : null}
        {sent.voiceStatus === 'failed' ? (
          <Text style={styles.hint}>The voice note could not be turned into text.</Text>
        ) : null}
        <Pressable
          style={styles.link}
          onPress={() => {
            setSent(null);
            setChoice(sent.outcome);
          }}
          accessibilityRole="button"
        >
          <Text style={styles.linkText}>Change my answer</Text>
        </Pressable>
      </View>
    );
  }

  const notWorked = choice === 'not_worked';
  const busy = sending || voice.recording;
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Prototype feedback (optional)</Text>
      <Text style={styles.body}>Did everything work as expected in this consult?</Text>
      <View style={styles.chips}>
        <Chip
          label="Everything worked"
          selected={choice === 'worked'}
          disabled={busy}
          onPress={() => {
            setChoice('worked');
            void send('worked');
          }}
        />
        <Chip
          label="Something didn't work"
          selected={notWorked}
          disabled={busy}
          onPress={() => setChoice('not_worked')}
        />
      </View>
      {notWorked ? (
        <>
          <Text style={styles.overline}>WHAT DIDN&apos;T WORK? (TAP ALL THAT APPLY)</Text>
          <View style={styles.chips}>
            {CONSULT_FEEDBACK_AREAS.map((a) => (
              <Chip
                key={a}
                label={CONSULT_FEEDBACK_AREA_LABEL[a]}
                selected={areas.includes(a)}
                disabled={sending}
                onPress={() => setAreas(toggleArea(areas, a))}
              />
            ))}
          </View>
          <Text style={styles.label}>Tell us more (type or record)</Text>
          <TextInput
            style={styles.input}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={FEEDBACK_NOTE_MAX}
            editable={!sending}
            accessibilityLabel="What didn't work"
          />
          <VoiceNoteControl voice={voice} disabled={sending} />
          <Text style={styles.hint}>
            Please don&apos;t include patient names or details. Seen only by the project team on the admin
            dashboard.
          </Text>
        </>
      ) : null}
      {voice.error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {voice.error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          style={styles.outline}
          onPress={() => {
            voice.stop();
            setSkipped(true);
          }}
          disabled={sending}
          accessibilityRole="button"
        >
          <Text style={styles.outlineText}>Skip</Text>
        </Pressable>
        {notWorked ? (
          <Pressable
            style={[styles.primary, (!areas.length || busy) && styles.disabled]}
            onPress={() => void send('not_worked')}
            disabled={!areas.length || busy}
            accessibilityRole="button"
          >
            {sending ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.primaryText}>Send feedback</Text>
            )}
          </Pressable>
        ) : sending ? (
          <ActivityIndicator color={colors.primary} />
        ) : null}
      </View>
    </View>
  );
}

function Chip({
  label,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={[styles.chip, selected && styles.chipSelected]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceContainer,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  title: { ...type.title, color: colors.onSurface },
  body: { ...type.body, color: colors.onSurface },
  heard: { ...type.body, color: colors.onSurface, fontStyle: 'italic' },
  hint: { ...type.label, color: colors.onSurfaceVariant },
  overline: { ...type.caption, color: colors.onSurfaceVariant, marginTop: spacing.xs },
  label: { ...type.label, color: colors.onSurfaceVariant },
  error: { ...type.body, color: colors.error },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...type.labelLarge, color: colors.onSurface },
  chipTextSelected: { color: colors.onPrimary },
  input: {
    ...type.body,
    minHeight: 72,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    padding: spacing.sm,
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  actions: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', marginTop: spacing.xs },
  outline: {
    flex: 1,
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineText: { ...type.labelLarge, color: colors.primary },
  primary: {
    flex: 1,
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
  disabled: { opacity: 0.4 },
  link: { minHeight: MIN_TAP, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { ...type.labelLarge, color: colors.primary },
});
