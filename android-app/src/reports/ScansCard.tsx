import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text } from 'react-native';
import { useRouter } from 'expo-router';
import type { VisitScan } from '@swasthyaiq/shared';
import { api } from '../auth/SessionProvider';
import Card, { cardStyles } from '../patient/Card';
import { colors } from '../theme/tokens';
import { scannerProblem, scanPages } from './pick';
import { anyReading, queuedLine, scanLine } from './report-status';
import { onReportUploaded, reportUploads } from './reports';
import { Row } from './ReportsCard';

/**
 * DIG-62: pages scanned in a consult (a handwritten note, an old record). The Google ML Kit
 * scanner finds the edges, crops and cleans up each page; the pages are queued on the phone
 * first (so scanning works without a signal), then kept with the visit as one file, whether or
 * not their text is used. DIG-63: the text is read in the background by OCR.
 */

/** Opens the scanner and queues the pages for the visit. */
export async function scanIntoVisit(
  patientId: string,
  visitId: string,
  ensureVisit?: () => Promise<boolean>,
): Promise<void> {
  let files: Awaited<ReturnType<typeof scanPages>> = null;
  try {
    files = await scanPages();
  } catch (e) {
    Alert.alert('Could not open the scanner', scannerProblem(e));
    return;
  }
  if (!files) return;
  // The server must know the visit before the pages arrive; offline, the queue waits for it.
  await ensureVisit?.().catch(() => false);
  try {
    await reportUploads.add({ patientId, visitId, kind: 'scan', files });
  } catch (e) {
    Alert.alert('Pages not added', (e as Error).message);
  }
}

const POLL_MS = 5_000;

const queuedScans = (patientId: string, visitId: string) =>
  reportUploads.pending(patientId).filter((u) => u.kind === 'scan' && u.visitId === visitId);

export default function ScansCard({
  patientId,
  visitId,
  hideWhenEmpty = false,
}: {
  patientId: string;
  visitId: string;
  /** In the consult the card shows only once something was scanned. */
  hideWhenEmpty?: boolean;
}) {
  const router = useRouter();
  const [scans, setScans] = useState<VisitScan[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [queued, setQueued] = useState(() => queuedScans(patientId, visitId));
  useEffect(() => {
    setQueued(queuedScans(patientId, visitId));
    return reportUploads.subscribe(() => setQueued(queuedScans(patientId, visitId)));
  }, [patientId, visitId]);

  const refresh = useCallback(async () => {
    try {
      setScans(await api.visitScans(visitId));
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [visitId]);

  useEffect(() => {
    void refresh();
    return onReportUploaded((id) => {
      if (id === patientId) void refresh();
    });
  }, [patientId, refresh]);

  // DIG-63: keep checking while the text is being read.
  const reading = scans ? anyReading(scans) : false;
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [reading, refresh]);

  const empty = !queued.length && !scans?.length;
  if (hideWhenEmpty && empty) return null;

  return (
    <Card title="Scanned pages">
      {scans === null && !loadError ? <ActivityIndicator color={colors.primary} /> : null}
      {loadError ? <Text style={cardStyles.empty}>Scanned pages could not be loaded.</Text> : null}
      {empty && scans !== null ? <Text style={cardStyles.empty}>No pages scanned in this visit.</Text> : null}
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
      {(scans ?? []).map((s) => (
        <Row
          key={s.id}
          s={scanLine(s)}
          by={s.createdByName}
          onPress={() => router.push({ pathname: '/report', params: { id: s.id, scan: '1' } })}
        />
      ))}
    </Card>
  );
}
