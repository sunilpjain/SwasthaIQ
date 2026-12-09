import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { voiceClock } from './feedback-voice';
import type { useVoiceNote } from './useVoiceNote';

/** Record / Stop / Remove for a voice note of up to 30 s (DIG-78/92). */
export default function VoiceNoteControl({
  voice,
  disabled,
}: {
  voice: ReturnType<typeof useVoiceNote>;
  disabled?: boolean;
}) {
  if (!voice.available) return null;
  return (
    <View style={styles.voice}>
      {voice.recording ? (
        <>
          <Text style={styles.recording}>● Recording {voiceClock(voice.chunks)}</Text>
          <Pressable style={styles.button} onPress={voice.stop} accessibilityRole="button">
            <Text style={styles.buttonText}>Stop</Text>
          </Pressable>
        </>
      ) : voice.hasVoice ? (
        <>
          <Text style={styles.body}>Voice note {voiceClock(voice.chunks).split(' of ')[0]}</Text>
          <Pressable
            style={styles.button}
            onPress={voice.discard}
            disabled={disabled}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>Remove</Text>
          </Pressable>
        </>
      ) : (
        <Pressable
          style={styles.button}
          onPress={() => void voice.start()}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel="Record a voice note, up to 30 seconds"
        >
          <Text style={styles.buttonText}>🎤 Record a voice note (up to 30 s)</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  voice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap' },
  recording: { ...type.bodyStrong, color: colors.error },
  body: { ...type.body, color: colors.onSurface },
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
});
