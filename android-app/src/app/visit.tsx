import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  buildReview,
  lineSig,
  lineTitle,
  specialtyOrDefault,
  type NoteField,
  type VisitDetail,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api, useSession } from '../auth/SessionProvider';
import { canEdit } from '../consult/amend';
import { SourceBadge } from '../consult/FieldBox';
import Card, { cardStyles } from '../patient/Card';
import { labFlag, labText, shortDate } from '../patient/summary-view';
import { amendmentLine, versionLine, visitTag } from '../patient/visit-record';
import { istTime } from '../queue/queue-view';
import TextBlocks from '../reports/TextBlocks';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import PhotosCard from '../photos/PhotosCard';
import ScansCard from '../reports/ScansCard';

type Load =
  { status: 'loading' } | { status: 'error'; offline: boolean } | { status: 'ready'; v: VisitDetail };

/**
 * Read-only visit record (DIG-49): the note with source badges, diagnoses, the prescription, lab
 * values and the edits after signing. Earlier versions open read-only; either doctor can read.
 */
export default function VisitRecordScreen() {
  const { visitId, version } = useLocalSearchParams<{ visitId: string; version?: string }>();
  const router = useRouter();
  const { me } = useSession();
  const myId = me?.id ?? null;
  const [load, setLoad] = useState<Load>({ status: 'loading' });

  const start = useCallback(async () => {
    if (!visitId) return;
    setLoad({ status: 'loading' });
    try {
      setLoad({ status: 'ready', v: await api.visit(visitId, version ? Number(version) : undefined) });
    } catch (e) {
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [visitId, version]);

  useEffect(() => {
    void start();
  }, [start]);

  if (load.status !== 'ready') {
    return (
      <View style={styles.center}>
        {load.status === 'loading' ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <Text style={styles.errorTitle}>
              {load.offline ? 'No connection' : 'Could not open the visit'}
            </Text>
            <Pressable style={styles.outline} onPress={() => void start()} accessibilityRole="button">
              <Text style={styles.outlineText}>Try again</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  const v = load.v;
  const fields: Record<string, NoteField> = {};
  for (const f of v.fields) fields[`${f.section}.${f.key}`] = f;
  const review = buildReview({
    specialty: specialtyOrDefault(v.doctorSpecialty),
    fields,
    diagnoses: v.diagnoses,
    investigations: v.investigations,
    followUp: v.followUp,
    knownAllergies: [],
    now: new Date(`${v.visitDate}T06:30:00Z`),
  }).sections.filter((s) => s.title !== 'Allergy'); // allergies live on the patient, not the visit
  const earlier = v.version < v.latestVersion;
  const open = (n?: number) =>
    router.push({ pathname: '/visit', params: { visitId: v.id, ...(n ? { version: String(n) } : {}) } });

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
            Visit · {shortDate(v.visitDate, true)}
          </Text>
          <Text style={styles.sub}>
            {visitTag(v, myId)} · {versionLine(v)}
          </Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {earlier ? (
          <View style={styles.banner} accessibilityRole="alert">
            <Text style={styles.bannerText}>
              You are reading version {v.version} as it was {v.version === 1 ? 'signed' : 'saved'}. The latest
              is version {v.latestVersion}.
            </Text>
            <Pressable onPress={() => open()} style={styles.link} accessibilityRole="button">
              <Text style={styles.outlineText}>Open the latest version</Text>
            </Pressable>
          </View>
        ) : null}

        {review.map((s) => (
          <Card key={s.title} title={s.title}>
            {s.lines.map((l, i) => (
              <View key={`${s.title}-${i}`} style={styles.line}>
                <Text style={styles.lineText}>{l.text}</Text>
                {l.source ? <SourceBadge source={l.source} /> : null}
              </View>
            ))}
          </Card>
        ))}

        <Card title="Prescription">
          {v.rxLines.length === 0 ? <Text style={cardStyles.empty}>No medicines.</Text> : null}
          {v.rxLines.map((l, i) => (
            <View key={l.id} style={styles.med}>
              <Text style={styles.medTitle}>
                {i + 1}. {lineTitle(l)}
              </Text>
              <Text style={styles.lineText}>{lineSig(l)}</Text>
              {l.taper ? <Text style={styles.subText}>Taper: {l.taper}</Text> : null}
              {l.instructionsLocal ? <Text style={styles.subText}>{l.instructionsLocal}</Text> : null}
            </View>
          ))}
          {v.status === 'signed' && !earlier ? (
            <Pressable
              style={styles.link}
              onPress={() => router.push({ pathname: '/summary', params: { visitId: v.id } })}
              accessibilityRole="button"
            >
              <Text style={styles.outlineText}>A4 summary with the prescription</Text>
            </Pressable>
          ) : null}
        </Card>

        <Card title="Lab values">
          {v.labReports.length === 0 ? (
            <Text style={cardStyles.empty}>No lab reports with this visit.</Text>
          ) : null}
          {v.labReports.map((r) => (
            <View key={r.id} style={{ gap: spacing.xs }}>
              <Text style={styles.subText}>
                {shortDate(r.reportDate, true)}
                {r.labName ? ` · ${r.labName}` : ''}
              </Text>
              {r.values.map((lv) => {
                const flag = labFlag(lv);
                return (
                  <View key={lv.testCode} style={cardStyles.line}>
                    <Text style={cardStyles.lineText}>{labText(lv)}</Text>
                    <Text style={[styles.flag, flag.tone !== 'normal' && { color: colors.error }]}>
                      {flag.label}
                    </Text>
                  </View>
                );
              })}
              <TextBlocks blocks={r.textBlocks} />
            </View>
          ))}
        </Card>

        {/* DIG-62: pages scanned during the consult. */}
        <ScansCard patientId={v.patientId} visitId={v.id} />
        {/* DIG-94: photos on the visit (both doctors see them). */}
        <PhotosCard
          patientId={v.patientId}
          visitId={v.id}
          specialty={specialtyOrDefault(v.doctorSpecialty)}
          canAdd={false}
          hideWhenEmpty
        />

        <Card title="Edits after signing">
          {v.amendments.length === 0 ? (
            <Text style={cardStyles.empty}>
              {v.latestVersion > 1 && earlier
                ? 'Later edits are in newer versions.'
                : 'Not edited since signing.'}
            </Text>
          ) : null}
          {v.amendments.map((a) => (
            <Pressable
              key={a.id}
              style={styles.amend}
              onPress={() => open(a.version)}
              accessibilityRole="button"
              accessibilityLabel={`Open version ${a.version}`}
            >
              <Text style={styles.lineText}>{amendmentLine(a, myId)}</Text>
              <Text style={styles.subText}>{istTime(a.createdAt)} · tap to open this version</Text>
            </Pressable>
          ))}
          {v.latestVersion > 1 && v.version !== 1 ? (
            <Pressable style={styles.link} onPress={() => open(1)} accessibilityRole="button">
              <Text style={styles.outlineText}>Open version 1 as signed</Text>
            </Pressable>
          ) : null}
        </Card>

        {!earlier && canEdit(v, myId) ? (
          <Pressable
            style={styles.primary}
            onPress={() => router.navigate({ pathname: '/consult', params: { id: v.patientId, edit: v.id } })}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>Edit note</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceContainer },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  errorTitle: { ...type.title, color: colors.onSurface },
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
  content: { padding: spacing.md, gap: spacing.md },
  banner: {
    backgroundColor: colors.secondaryContainer,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.xs,
  },
  bannerText: { ...type.body, color: colors.onSecondaryContainer },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  lineText: { ...type.body, color: colors.onSurface, flex: 1 },
  subText: { ...type.label, color: colors.onSurfaceVariant },
  med: { gap: 2, paddingVertical: spacing.xs },
  medTitle: { ...type.bodyStrong, color: colors.onSurface },
  flag: { ...type.label, color: colors.onSurfaceVariant },
  amend: { minHeight: MIN_TAP, justifyContent: 'center', paddingVertical: spacing.xs },
  link: { alignSelf: 'flex-start', minHeight: MIN_TAP, justifyContent: 'center' },
  outline: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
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
