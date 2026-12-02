import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Pdf from 'react-native-pdf';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { hasGlasses, type NoteField } from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api, useSession } from '../auth/SessionProvider';
import { printPdf, savePdf, sharePdf } from '../summary/pdf-files';
import SectionsSheet from '../summary/SectionsSheet';
import { track } from '../usage/usage';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

type Load =
  | { status: 'loading' }
  | { status: 'error'; offline: boolean }
  | { status: 'ready'; uri: string; version: number; signed: boolean; mine: boolean; glasses: boolean };

/**
 * The A4 consultation summary with the prescription (DIG-73): preview in the app, share through
 * the Android share sheet, print, or reword a print copy. `file` is a print copy just made.
 */
export default function SummaryScreen() {
  const { visitId, file, version, kind } = useLocalSearchParams<{
    visitId: string;
    file?: string;
    version?: string;
    /** "glasses": the one-page spectacle prescription (DIG-105). */
    kind?: string;
  }>();
  const glassesPage = kind === 'glasses';
  const router = useRouter();
  const { me } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const edited = !!file;
  // DIG-104: sections chosen for this print only (null = the doctor's default).
  const [choice, setChoice] = useState<string[] | null>(null);
  const [sheet, setSheet] = useState(false);

  const start = useCallback(async () => {
    if (!visitId || !me) return;
    setLoad({ status: 'loading' });
    try {
      const v = await api.visit(visitId);
      const mine = v.doctorId === me.id;
      const fields: Record<string, NoteField> = {};
      for (const f of v.fields) fields[`${f.section}.${f.key}`] = f;
      const base = { version: v.version, signed: v.status === 'signed', mine, glasses: hasGlasses(fields) };
      if (file) {
        setLoad({ status: 'ready', uri: file, ...base, version: Number(version ?? v.version) });
        return;
      }
      const bytes = glassesPage
        ? await api.glassesPdf(visitId)
        : await api.summaryPdf(visitId, choice ? { hide: choice, custom: true } : {});
      const name = glassesPage ? 'glasses' : choice ? 'summary-chosen' : 'summary';
      const uri = await savePdf(bytes, `${name}-${visitId}-v${v.version}.pdf`);
      setLoad({ status: 'ready', uri, ...base });
      track({ type: 'pdf.viewed', visitId, screen: glassesPage ? 'glasses' : 'summary' });
    } catch (e) {
      track({
        type: 'app.error',
        code: e instanceof ApiError ? e.code.slice(0, 40) : 'unknown',
        screen: 'summary',
      });
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [visitId, file, version, me, glassesPage, choice]);

  useEffect(() => {
    void start();
  }, [start]);

  async function act(what: 'share' | 'print', uri: string) {
    try {
      await (what === 'share' ? sharePdf(uri) : printPdf(uri));
      if (what === 'share')
        track({ type: 'pdf.shared', visitId, screen: glassesPage ? 'glasses' : 'summary' });
    } catch {
      Alert.alert(what === 'share' ? 'Could not share' : 'Could not print', 'Try again.');
    }
  }

  const title =
    load.status !== 'ready'
      ? 'A4 summary'
      : `${load.signed ? `Version ${load.version}` : 'Draft preview'}${edited ? ' · print copy edited' : ''}${
          choice ? ' · sections chosen' : ''
        }`;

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
            {glassesPage ? 'Spectacle prescription' : 'Consultation summary'}
          </Text>
          <Text style={styles.sub}>{title}</Text>
        </View>
      </View>

      {load.status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.note}>Preparing the A4…</Text>
        </View>
      ) : load.status === 'error' ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>{load.offline ? 'No connection' : 'Could not open the A4'}</Text>
          <Pressable style={styles.outline} onPress={() => void start()} accessibilityRole="button">
            <Text style={styles.outlineText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Pdf
            source={{ uri: load.uri, cache: false }}
            style={styles.pdf}
            trustAllCerts={false}
            onError={() => setLoad({ status: 'error', offline: false })}
          />
          {!load.signed ? (
            <Text style={styles.draftNote}>Draft preview. Sign the consult to lock it as version 1.</Text>
          ) : null}
          {!glassesPage && !edited ? (
            <Pressable
              style={styles.sectionsLink}
              onPress={() => setSheet(true)}
              accessibilityRole="button"
              accessibilityLabel="Choose the sections to print"
            >
              <Text style={styles.outlineText}>
                Sections{choice ? ` · ${choice.length} hidden for this print` : ' · my default'}
              </Text>
            </Pressable>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              style={[styles.primary, styles.action]}
              onPress={() => void act('share', load.uri)}
              accessibilityRole="button"
            >
              <Text style={styles.primaryText}>Share</Text>
            </Pressable>
            <Pressable
              style={[styles.outline, styles.action]}
              onPress={() => void act('print', load.uri)}
              accessibilityRole="button"
            >
              <Text style={styles.outlineText}>Print</Text>
            </Pressable>
            {load.glasses && !glassesPage && !edited ? (
              <Pressable
                style={[styles.outline, styles.action]}
                onPress={() => router.push({ pathname: '/summary', params: { visitId, kind: 'glasses' } })}
                accessibilityRole="button"
                accessibilityLabel="Open the one-page glasses prescription"
              >
                <Text style={styles.outlineText}>Glasses page</Text>
              </Pressable>
            ) : null}
            {load.mine && !glassesPage ? (
              <Pressable
                style={[styles.outline, styles.action]}
                onPress={() =>
                  router.push({
                    pathname: '/print-copy',
                    params: { visitId, ...(choice ? { hide: choice.join(','), custom: '1' } : {}) },
                  })
                }
                accessibilityRole="button"
              >
                <Text style={styles.outlineText}>Edit print copy</Text>
              </Pressable>
            ) : null}
          </View>
        </>
      )}
      {visitId ? (
        <SectionsSheet
          visible={sheet}
          visitId={visitId}
          hidden={choice ?? []}
          onClose={() => setSheet(false)}
          onApply={(hidden, isDefault) => {
            setSheet(false);
            setChoice(isDefault ? null : hidden);
            if (isDefault && !choice) void start();
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceContainer },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    padding: spacing.sm,
  },
  back: { width: MIN_TAP, height: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 26, color: colors.onPrimary },
  title: { ...type.titleLarge, color: colors.onPrimary },
  sub: { ...type.label, color: colors.onPrimary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  errorTitle: { ...type.title, color: colors.onSurface },
  note: { ...type.label, color: colors.onSurfaceVariant },
  pdf: { flex: 1, backgroundColor: colors.surfaceContainer },
  sectionsLink: {
    minHeight: MIN_TAP,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  draftNote: {
    ...type.label,
    color: colors.onSurfaceVariant,
    textAlign: 'center',
    padding: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.outlineVariant,
  },
  // Two per row at most, so labels like "Edit print copy" are never cut off.
  action: { flexGrow: 1, flexBasis: '45%' },
  primary: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
  outline: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  outlineText: { ...type.labelLarge, color: colors.primary },
});
