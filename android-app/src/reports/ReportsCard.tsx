import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { PatientReport, ReportKind } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Card, { cardStyles } from '../patient/Card';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { pickPdf, pickPhotos, scanPages } from './pick';
import { anyReading, KIND_LABEL, queuedLine, reportLine, type StatusLine, type Tone } from './report-status';
import { onReportUploaded, reportUploads } from './reports';
import type { PickedFile } from './upload-queue';

/**
 * DIG-65: the patient's reports, with "Add report" (scan, photos or a PDF) for the patient's own
 * doctor. Reports are queued on the phone first, so adding one works without a signal. In a
 * consult, a new report is linked to that visit.
 */

const POLL_MS = 5_000;

export default function ReportsCard({
  patientId,
  visitId,
  canAdd,
}: {
  patientId: string;
  /** The consult's visit; null on the patient summary. */
  visitId: string | null;
  canAdd: boolean;
}) {
  const router = useRouter();
  const [reports, setReports] = useState<PatientReport[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [sheet, setSheet] = useState(false);
  // Scanned pages (DIG-62) have their own card in the consult.
  const queuedReports = useCallback(
    () => reportUploads.pending(patientId).filter((u) => u.kind !== 'scan'),
    [patientId],
  );
  const [queued, setQueued] = useState(queuedReports);
  useEffect(() => {
    setQueued(queuedReports());
    return reportUploads.subscribe(() => setQueued(queuedReports()));
  }, [queuedReports]);

  const refresh = useCallback(async () => {
    try {
      setReports(await api.reports(patientId));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [patientId]);

  useEffect(() => {
    void refresh();
    return onReportUploaded((id) => {
      if (id === patientId) void refresh();
    });
  }, [patientId, refresh]);

  // Keep checking while a report is being read.
  const reading = reports ? anyReading(reports) : false;
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [reading, refresh]);

  async function add(kind: ReportKind, source: 'scan' | 'photos' | 'pdf') {
    setSheet(false);
    let files: PickedFile[] | null = null;
    try {
      files =
        source === 'scan' ? await scanPages() : source === 'photos' ? await pickPhotos() : await pickPdf();
    } catch {
      Alert.alert(
        'Could not open',
        source === 'scan' ? 'The scanner did not start. Try photos instead.' : 'Try again.',
      );
      return;
    }
    if (!files) return;
    try {
      await reportUploads.add({ patientId, visitId, kind, files });
    } catch (e) {
      Alert.alert('Report not added', (e as Error).message);
      return;
    }
  }

  const empty = !queued.length && reports !== null && !reports.length;

  return (
    <Card title="Reports" action={canAdd ? 'Add report' : undefined} onAction={() => setSheet(true)}>
      {reports === null && !loadError ? <ActivityIndicator color={colors.primary} /> : null}
      {loadError ? <Text style={cardStyles.empty}>Reports could not be loaded. Pull to refresh.</Text> : null}
      {empty ? (
        <Text style={cardStyles.empty}>
          No reports yet.{canAdd ? ' Add a lab report or a scan report (USG, OGD, CT, OCT).' : ''}
        </Text>
      ) : null}

      {queued.map((u) => (
        <Row
          key={u.clientUploadId}
          s={queuedLine(u)}
          actions={
            u.state === 'failed'
              ? [
                  { label: 'Remove', onPress: () => void reportUploads.remove(u.clientUploadId) },
                  { label: 'Try again', onPress: () => void reportUploads.retry(u.clientUploadId) },
                ]
              : []
          }
        />
      ))}

      {(reports ?? []).map((r) => (
        <Row
          key={r.id}
          s={reportLine(r)}
          by={r.createdByName}
          onPress={() =>
            // DIG-67: the patient's own doctor goes straight to confirming a report just read.
            canAdd && r.kind === 'lab_report' && r.status === 'ready' && r.lab && !r.lab.confirmed
              ? router.push({ pathname: '/lab-confirm', params: { id: r.id } })
              : router.push({ pathname: '/report', params: { id: r.id, own: canAdd ? '1' : '' } })
          }
        />
      ))}

      <AddSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        onPick={(kind, source) => void add(kind, source)}
      />
    </Card>
  );
}

export const TONE: Record<Tone, string> = {
  normal: colors.onSurfaceVariant,
  busy: colors.primary,
  attention: colors.warning,
  error: colors.error,
};

/** One report line; DIG-62's scans card uses it too. */
export function Row({
  s,
  by,
  onPress,
  actions = [],
}: {
  s: StatusLine;
  by?: string;
  onPress?: () => void;
  actions?: { label: string; onPress: () => void }[];
}) {
  const body = (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{s.title}</Text>
        <Text style={[styles.rowLine, { color: TONE[s.tone] }]}>{s.line}</Text>
        {by ? <Text style={styles.by}>Added by {by}</Text> : null}
      </View>
      {onPress ? <Text style={styles.chevron}>›</Text> : null}
    </View>
  );
  return (
    <View>
      {onPress ? (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${s.title}. ${s.line}. Open`}
        >
          {body}
        </Pressable>
      ) : (
        body
      )}
      {actions.length ? (
        <View style={styles.rowActions}>
          {actions.map((a) => (
            <Pressable
              key={a.label}
              onPress={a.onPress}
              style={styles.smallButton}
              accessibilityRole="button"
            >
              <Text style={styles.smallButtonText}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function AddSheet({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (kind: ReportKind, source: 'scan' | 'photos' | 'pdf') => void;
}) {
  const [kind, setKind] = useState<ReportKind | null>(null);
  const close = () => {
    setKind(null);
    onClose();
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close" />
      <View style={styles.sheet}>
        <Text style={styles.sheetTitle} accessibilityRole="header">
          {kind ? `Add ${KIND_LABEL[kind].toLowerCase()}` : 'Add report'}
        </Text>
        {!kind ? (
          <>
            <Choice
              label="Lab report"
              hint="Blood, urine and stool tests: values are read for you to confirm"
              onPress={() => setKind('lab_report')}
            />
            <Choice
              label="Other report"
              hint="USG, OGD, CT, OCT and similar: a short summary is read"
              onPress={() => setKind('narrative_report')}
            />
          </>
        ) : (
          <>
            <Choice
              label="Scan with camera"
              hint="Edges found and cropped; several pages"
              onPress={() => go('scan')}
            />
            <Choice label="Choose photos" hint="Up to 10 from the phone" onPress={() => go('photos')} />
            <Choice label="Choose a PDF" hint="From Downloads, WhatsApp or Drive" onPress={() => go('pdf')} />
          </>
        )}
        <Pressable
          style={styles.cancel}
          onPress={kind ? () => setKind(null) : close}
          accessibilityRole="button"
        >
          <Text style={styles.smallButtonText}>{kind ? 'Back' : 'Cancel'}</Text>
        </Pressable>
      </View>
    </Modal>
  );

  function go(source: 'scan' | 'photos' | 'pdf') {
    if (!kind) return;
    const k = kind;
    setKind(null);
    onPick(k, source);
  }
}

function Choice({ label, hint, onPress }: { label: string; hint: string; onPress: () => void }) {
  return (
    <Pressable style={styles.choice} onPress={onPress} accessibilityRole="button" accessibilityHint={hint}>
      <Text style={styles.choiceLabel}>{label}</Text>
      <Text style={styles.choiceHint}>{hint}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
    minHeight: MIN_TAP,
  },
  rowTitle: { ...type.bodyStrong, color: colors.onSurface },
  rowLine: { ...type.body },
  by: { ...type.label, color: colors.onSurfaceVariant },
  chevron: { fontSize: 22, color: colors.onSurfaceVariant },
  rowActions: { flexDirection: 'row', gap: spacing.sm, justifyContent: 'flex-end' },
  smallButton: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    justifyContent: 'center',
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
  },
  smallButtonText: { ...type.labelLarge, color: colors.primary },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.32)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  sheetTitle: { ...type.titleLarge, color: colors.onSurface, marginBottom: spacing.xs },
  choice: {
    minHeight: MIN_TAP + 8,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  choiceLabel: { ...type.bodyStrong, color: colors.onSurface },
  choiceHint: { ...type.label, color: colors.onSurfaceVariant },
  cancel: { minHeight: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
});
