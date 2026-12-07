import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { photoUri } from '../photos/PhotosCard';
import { colors, MIN_TAP, spacing, type } from '../theme/tokens';

/** DIG-94: one visit photo, full screen, pinch to zoom. */
export default function PhotoScreen() {
  const { id, title, sub } = useLocalSearchParams<{ id: string; title?: string; sub?: string }>();
  const router = useRouter();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!id) return;
    let live = true;
    photoUri(id)
      .then((u) => live && setUri(u))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id]);

  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Text style={styles.backText}>←</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} accessibilityRole="header">
            {title ?? 'Photo'}
          </Text>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
        </View>
      </View>
      {uri ? (
        <ScrollView
          style={styles.file}
          contentContainerStyle={{ flexGrow: 1 }}
          maximumZoomScale={5}
          minimumZoomScale={1}
          centerContent
        >
          <Image
            source={{ uri }}
            style={styles.image}
            resizeMode="contain"
            accessibilityLabel={title ?? 'Photo'}
          />
        </ScrollView>
      ) : (
        <View style={styles.center}>
          {failed ? (
            <Text style={styles.errorTitle}>The photo could not be loaded.</Text>
          ) : (
            <ActivityIndicator color={colors.primary} />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
  },
  back: { minWidth: MIN_TAP, minHeight: MIN_TAP, justifyContent: 'center' },
  backText: { fontSize: 24, color: colors.onSurface },
  title: { ...type.title, color: colors.onSurface },
  sub: { ...type.label, color: colors.onSurfaceVariant },
  file: { flex: 1 },
  image: { flex: 1, width: '100%', minHeight: 500 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  errorTitle: { ...type.title, color: '#fff' },
});
