import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Pdf from 'react-native-pdf';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  acceptAllIds,
  fieldLabel,
  isLowConfidence,
  proposalKey,
  replacesCurrent,
  type FieldProposal,
  type ProposalDecision,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import { getDraft } from '../consult/draft-registry';
import { SourceBadge } from '../consult/FieldBox';
import { saveReportFile } from '../reports/report-files';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

type Load = { status: 'loading' } | { status: 'error'; offline: boolean } | { status: 'ready' };

/**
 * DIG-55: dictated or scanned values, one per field, before they enter the note: Accept, Edit or
 * Reject each, or "Accept all" for the confident ones that don't overwrite anything. Amber: unsure,
 * with alternatives to pick from. For scans, the page is shown above the lines read from it.
 */
export default function ProposalsScreen() {
  const { visitId, patientId } = useLocalSearchParams<{ visitId: string; patientId: string }>();
  const router = useRouter();
  const { height } = useWindowDimensions();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [items, setItems] = useState<FieldProposal[]>([]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [page, setPage] = useState<{ attachmentId: string; uri: string; isPdf: boolean } | null>(null);
  const [showPage, setShowPage] = useState(true);

  const start = useCallback(async () => {
    if (!visitId) return;
    setLoad({ status: 'loading' });
    try {
      setItems(await api.proposals(visitId));
      setLoad({ status: 'ready' });
    } catch (e) {
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [visitId]);

  useEffect(() => {
    void start();
  }, [start]);

  // For scans, show the page the first waiting lines were read from.
  const attachmentId = items.find((p) => p.attachmentId)?.attachmentId ?? null;
  useEffect(() => {
    if (!attachmentId || page?.attachmentId === attachmentId) return;
    void api
      .reportFile(attachmentId)
      .then((bytes) => saveReportFile(bytes, attachmentId))
      .then((f) => setPage({ attachmentId, ...f }))
      .catch(() => setPage(null));
  }, [attachmentId, page?.attachmentId]);

  async function send(decisions: ProposalDecision[]) {
    if (!visitId || !decisions.length) return;
    setBusy(true);
    try {
      const res = await api.decideProposals(visitId, { decisions });
      const decided = items.filter((p) => decisions.some((d) => d.id === p.id));
      const draft = patientId ? getDraft(patientId) : undefined;
      draft?.absorb(res.visit, decided.filter((p) => p.kind === 'field').map(proposalKey));
      // DIG-59: accepted medicines, tests, diagnoses and follow-up were added on the server.
      const lists = new Set(
        decided.flatMap((p) => (p.kind !== 'field' && accepted(decisions, p.id) ? [p.kind] : [])),
      );
      if (lists.size) draft?.absorbLists(res.visit, lists);
      setItems(res.proposals);
      setEditing(null);
      if (!res.proposals.length) router.back();
    } catch (e) {
      Alert.alert(
        'Not saved',
        e instanceof ApiError && e.code === 'network'
          ? 'No connection. Try again when connected.'
          : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }

  const confident = acceptAllIds(items);
  const source = items[0]?.source;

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
            {source === 'scanned' ? 'Review scanned values' : 'Review dictated values'}
          </Text>
          <Text style={styles.sub}>Nothing goes into the note until you accept it.</Text>
        </View>
      </View>

      {load.status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : load.status === 'error' ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>
            {load.offline ? 'No connection' : 'Could not load the values'}
          </Text>
          <Pressable style={styles.outline} onPress={() => void start()} accessibilityRole="button">
            <Text style={styles.outlineText}>Try again</Text>
          </Pressable>
        </View>
      ) : !items.length ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Nothing waiting</Text>
          <Pressable style={styles.outline} onPress={() => router.back()} accessibilityRole="button">
            <Text style={styles.outlineText}>Back to the consult</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {page ? (
            <>
              <Pressable
                style={styles.toggle}
                onPress={() => setShowPage(!showPage)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showPage }}
              >
                <Text style={styles.outlineText}>{showPage ? 'Hide the page' : 'Show the scanned page'}</Text>
              </Pressable>
              {showPage ? (
                <View style={{ height: height * 0.34 }}>
                  {page.isPdf ? (
                    <Pdf source={{ uri: page.uri, cache: false }} style={styles.file} trustAllCerts={false} />
                  ) : (
                    <ScrollView
                      style={styles.file}
                      maximumZoomScale={4}
                      contentContainerStyle={{ flexGrow: 1 }}
                    >
                      <Image
                        source={{ uri: page.uri }}
                        style={styles.image}
                        resizeMode="contain"
                        accessibilityLabel="Scanned page"
                      />
                    </ScrollView>
                  )}
                </View>
              ) : null}
            </>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {confident.length ? (
              <Pressable
                style={[styles.primary, busy && { opacity: 0.6 }]}
                disabled={busy}
                onPress={() => void send(confident.map((id) => ({ id, action: 'accept' })))}
                accessibilityRole="button"
                accessibilityHint="Accepts the confident values that don't replace anything"
              >
                <Text style={styles.primaryText}>Accept all confident ({confident.length})</Text>
              </Pressable>
            ) : null}

            {items.map((p) => {
              const low = isLowConfidence(p);
              const replaces = replacesCurrent(p);
              const isEditing = editing?.id === p.id;
              const isField = p.kind === 'field';
              return (
                <View key={p.id} style={[styles.card, low && styles.cardLow]}>
                  <View style={styles.cardTop}>
                    <Text style={styles.field}>{fieldLabel(p.section, p.key)}</Text>
                    <SourceBadge source={p.source} />
                  </View>
                  {low ? (
                    <Text style={styles.amber}>
                      Unsure ({Math.round(p.confidence * 100)}%): check before accepting
                    </Text>
                  ) : null}
                  {replaces ? (
                    <View style={styles.replaces}>
                      <Text style={styles.amber}>Replaces current</Text>
                      <Text style={styles.now}>Now: {p.current}</Text>
                    </View>
                  ) : null}
                  {isEditing ? (
                    <TextInput
                      style={styles.input}
                      value={editing.text}
                      onChangeText={(text) => setEditing({ id: p.id, text })}
                      multiline
                      autoFocus
                      accessibilityLabel={`Edit ${fieldLabel(p.section, p.key)}`}
                    />
                  ) : (
                    <Text style={styles.value}>{p.value}</Text>
                  )}
                  {p.kind !== 'field' ? <Text style={styles.altLabel}>{LIST_HINT[p.kind]}</Text> : null}
                  {low && p.alternatives.length && !isEditing ? (
                    <View style={styles.alts}>
                      <Text style={styles.altLabel}>Or:</Text>
                      {p.alternatives.map((a) => (
                        <Pressable
                          key={a}
                          style={styles.chip}
                          disabled={busy}
                          onPress={() => void send([{ id: p.id, action: 'accept', value: a }])}
                          accessibilityRole="button"
                          accessibilityLabel={`Accept ${a} instead`}
                        >
                          <Text style={styles.chipText}>{a}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                  <View style={styles.actions}>
                    {isEditing ? (
                      <>
                        <Action label="Cancel" onPress={() => setEditing(null)} disabled={busy} />
                        <Action
                          label="Save"
                          primary
                          disabled={busy || !editing.text.trim()}
                          onPress={() => void send([{ id: p.id, action: 'edit', value: editing.text }])}
                        />
                      </>
                    ) : (
                      <>
                        <Action
                          label="Reject"
                          onPress={() => void send([{ id: p.id, action: 'reject' }])}
                          disabled={busy}
                        />
                        {isField ? (
                          <Action
                            label="Edit"
                            onPress={() => setEditing({ id: p.id, text: p.value })}
                            disabled={busy}
                          />
                        ) : null}
                        <Action
                          label="Accept"
                          primary
                          onPress={() => void send([{ id: p.id, action: 'accept' }])}
                          disabled={busy}
                        />
                      </>
                    )}
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}

/** DIG-59: list proposals are accepted as proposed; the doctor changes them on the note. */
const LIST_HINT: Record<Exclude<FieldProposal['kind'], 'field'>, string> = {
  rx_line: 'Accept adds it to Orders & Rx, where you can change the dose, timing or eye.',
  investigation: 'Accept adds it to the tests ordered.',
  diagnosis: 'Accept adds it to the diagnoses, where you can change the code or tags.',
  follow_up: 'Accept sets the follow-up date.',
};

function accepted(decisions: ProposalDecision[], id: string): boolean {
  return decisions.some((d) => d.id === id && d.action === 'accept');
}

function Action({
  label,
  onPress,
  primary,
  disabled,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[primary ? styles.smallPrimary : styles.smallOutline, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
    >
      <Text style={primary ? styles.primaryText : styles.outlineText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceContainer },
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
  errorTitle: { ...type.title, color: colors.onSurface },
  toggle: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  file: { flex: 1, backgroundColor: colors.surfaceContainer },
  image: { flex: 1, width: '100%', minHeight: 300 },
  content: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    padding: spacing.md,
    gap: spacing.xs,
  },
  cardLow: { borderColor: colors.warning, borderWidth: 2, backgroundColor: colors.warningContainer },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  field: { ...type.label, color: colors.onSurfaceVariant, flex: 1 },
  value: { ...type.body, color: colors.onSurface },
  amber: { ...type.label, color: colors.warning },
  replaces: { gap: 2 },
  now: { ...type.label, color: colors.onSurfaceVariant, textDecorationLine: 'line-through' },
  input: {
    ...type.body,
    color: colors.onSurface,
    minHeight: MIN_TAP * 1.5,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.sm,
    padding: spacing.sm,
    textAlignVertical: 'top',
    backgroundColor: colors.surface,
  },
  alts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  altLabel: { ...type.label, color: colors.onSurfaceVariant },
  chip: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    backgroundColor: colors.surface,
  },
  chipText: { ...type.labelLarge, color: colors.onSurface },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.xs },
  smallOutline: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  smallPrimary: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  outline: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  outlineText: { ...type.labelLarge, color: colors.primary },
  primary: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
});
