import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  dictationLanguages,
  dictationText,
  formatAudioDuration,
  type Dictation,
  type DictationSegment,
} from '@swasthyaiq/shared';
import { api, session as appSession } from '../auth/SessionProvider';
import { env } from '../config/env';
import Card, { cardStyles } from '../patient/Card';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { DictationSession, type DictationView, type SocketLike } from './dictation-session';
import { askMicPermission, nativeRecorder, recorderAvailable } from './pcm-recorder';

/**
 * DIG-56: live dictation on the consult screen. "Dictate" starts recording and streaming; the
 * words appear as the doctor speaks. Pause / Resume / Stop. The screen locking, a call or leaving
 * the app pauses it. Finished dictations are listed with their transcript and "Add to …", which
 * appends the text to the complaint & history field (a typed edit). DIG-59 later turns the
 * transcript into proposed note fields instead.
 */

/** React Native's WebSocket takes headers as a third argument (Android). */
type RNWebSocketCtor = new (
  url: string,
  protocols: string[] | undefined,
  options: { headers: Record<string, string> },
) => SocketLike;

function openSocket(url: string, token: string): SocketLike {
  const Ctor = WebSocket as unknown as RNWebSocketCtor;
  return new Ctor(url, undefined, { headers: { Authorization: `Bearer ${token}` } });
}

export default function DictationPanel({
  visitId,
  startRequest,
  fieldLabel,
  onAdd,
  ensureVisit,
  onActiveChange,
}: {
  visitId: string;
  /** Bumped by the Dictate button: starts a new dictation when none is going. */
  startRequest: number;
  /** e.g. "Complaint & history". */
  fieldLabel: string;
  onAdd: (text: string) => void;
  /** Saves the draft (an empty one if nothing is typed yet), so the visit exists on the server. */
  ensureVisit: () => Promise<boolean>;
  onActiveChange?: (active: boolean) => void;
}) {
  const [view, setView] = useState<DictationView | null>(null);
  const [saved, setSaved] = useState<Dictation[] | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const sessionRef = useRef<{ s: DictationSession; dispose: () => void } | null>(null);
  const handled = useRef(0);

  const load = useCallback(() => {
    api
      .dictations(visitId)
      .then(setSaved)
      .catch(() => setSaved((prev) => prev ?? [])); // a visit not saved yet has none
  }, [visitId]);
  useEffect(load, [load]);

  const active = !!view && view.phase !== 'stopped' && view.phase !== 'failed' && view.phase !== 'idle';
  useEffect(() => onActiveChange?.(active), [active, onActiveChange]);

  const start = useCallback(async () => {
    if (sessionRef.current && active) return;
    if (!recorderAvailable) {
      Alert.alert(
        'Update the app',
        'Dictation needs the latest SwasthyaIQ app. Install the new version to use it.',
      );
      return;
    }
    if (!(await askMicPermission())) {
      Alert.alert(
        'Microphone needed',
        'Dictation needs the microphone. You can allow it in Android Settings › Apps › SwasthyaIQ › Permissions.',
      );
      return;
    }
    sessionRef.current?.dispose();
    let s: DictationSession | null = null;
    const recorder = nativeRecorder({
      onChunk: (audio, level) => s?.onChunk(audio, level),
      onInterrupted: (reason) => s?.onInterrupted(reason),
    });
    s = new DictationSession(visitId, {
      wsUrl: env.wsUrl,
      getToken: () => appSession.getAccessToken(),
      openSocket,
      recorder,
      ensureVisit,
      onActivity: () => appSession.touch(),
    });
    const unsubscribe = s.subscribe((v) => {
      setView(v);
      if (v.phase === 'stopped') load();
    });
    sessionRef.current = {
      s,
      dispose: () => {
        unsubscribe();
        s?.dispose();
        recorder.dispose();
      },
    };
    setView(s.view);
    await s.start();
  }, [active, ensureVisit, load, visitId]);

  useEffect(() => {
    if (startRequest > handled.current) {
      handled.current = startRequest;
      void start();
    }
  }, [startRequest, start]);

  // Screen lock, a notification shade covering the app or switching apps: pause.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') sessionRef.current?.s.onInterrupted('background');
    });
    return () => sub.remove();
  }, []);

  // Leaving the consult: stop the mic. The dictation stays open on the server with its transcript.
  useEffect(
    () => () => {
      sessionRef.current?.dispose();
      sessionRef.current = null;
    },
    [],
  );

  const current = sessionRef.current?.s ?? null;
  const finished = (saved ?? []).filter((d) => d.id !== view?.dictationId || !active);

  return (
    <View style={{ gap: spacing.sm }}>
      {view && (active || view.phase === 'failed') ? (
        <RecordingCard
          view={view}
          onPause={() => void current?.pause()}
          onResume={() => void current?.resume()}
          onStop={() => void current?.stop()}
        />
      ) : null}
      {finished.length ? (
        <Card title={finished.length === 1 ? 'Dictation' : 'Dictations'}>
          {finished.map((d, i) => (
            <SavedDictation
              key={d.id}
              n={i + 1}
              d={d}
              fieldLabel={fieldLabel}
              added={added.has(d.id)}
              onAdd={() => {
                onAdd(dictationText(d.segments));
                setAdded((prev) => new Set(prev).add(d.id));
              }}
            />
          ))}
          <Text style={cardStyles.empty}>
            Check the words before adding them. Filling the note fields from dictation comes next.
          </Text>
        </Card>
      ) : null}
    </View>
  );
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function statusLine(v: DictationView): string {
  if (v.phase === 'failed') return 'Dictation stopped';
  if (v.phase === 'stopping')
    return v.connection === 'online' ? 'Finishing…' : 'Finishing · waiting for connection';
  const label = v.phase === 'paused' ? 'Paused' : 'Recording';
  return `${label} · ${clock(v.seconds)}`;
}

function RecordingCard({
  view: v,
  onPause,
  onResume,
  onStop,
}: {
  view: DictationView;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}) {
  const recording = v.phase === 'recording';
  const offline = v.connection !== 'online' && v.phase !== 'failed';
  return (
    <View style={[styles.rec, !recording && styles.recPaused]} accessibilityLiveRegion="polite">
      <View style={styles.recHead}>
        {recording ? <View style={styles.dot} /> : null}
        <Text style={styles.recTitle}>{statusLine(v)}</Text>
      </View>
      {recording ? <Waveform levels={v.levels} /> : null}
      {offline && v.phase !== 'stopping' ? (
        <Text style={styles.note}>
          {v.connection === 'connecting' ? 'Connecting…' : 'No connection'} · what you say is kept on this
          phone and sent when it reconnects
        </Text>
      ) : null}
      {v.notice ? <Text style={styles.note}>{v.notice}</Text> : null}
      <Transcript segments={v.segments} partial={v.partial} />
      {v.phase === 'recording' || v.phase === 'paused' ? (
        <View style={styles.buttons}>
          <Pressable
            style={[styles.btn, styles.btnOutline]}
            onPress={recording ? onPause : onResume}
            accessibilityRole="button"
          >
            <Text style={styles.btnOutlineText}>{recording ? 'Pause' : 'Resume'}</Text>
          </Pressable>
          <Pressable style={[styles.btn, styles.btnFilled]} onPress={onStop} accessibilityRole="button">
            <Text style={styles.btnFilledText}>Stop</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function Waveform({ levels }: { levels: number[] }) {
  const bars = Array.from({ length: 32 }, (_, i) => levels[levels.length - 32 + i] ?? 0);
  return (
    <View style={styles.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {bars.map((l, i) => (
        <View key={i} style={[styles.bar, { height: 6 + Math.round(l * 34) }]} />
      ))}
    </View>
  );
}

function Transcript({ segments, partial }: { segments: DictationSegment[]; partial: string }) {
  if (!segments.length && !partial) {
    return <Text style={styles.hint}>Start speaking. Words appear here as you talk.</Text>;
  }
  return (
    <Text style={styles.transcript} selectable>
      {dictationText(segments)}
      {partial ? (
        <Text style={styles.partial}>
          {segments.length ? ' ' : ''}
          {partial}
        </Text>
      ) : null}
    </Text>
  );
}

function SavedDictation({
  n,
  d,
  fieldLabel,
  added,
  onAdd,
}: {
  n: number;
  d: Dictation;
  fieldLabel: string;
  added: boolean;
  onAdd: () => void;
}) {
  const text = dictationText(d.segments);
  const langs = dictationLanguages(d.segments);
  const meta = [
    `Dictation ${n}`,
    formatAudioDuration(d.audioSeconds),
    ...(langs.length ? [langs.join(', ')] : []),
  ];
  return (
    <View style={styles.saved}>
      <Text style={styles.savedMeta}>
        {meta.join(' · ')}
        {d.status === 'open' ? ' · not finished' : ''}
      </Text>
      <Text style={styles.transcript} selectable>
        {text || 'Nothing was transcribed.'}
      </Text>
      {text ? (
        <Pressable
          style={[styles.btn, styles.btnOutline, added && { opacity: 0.6 }]}
          onPress={onAdd}
          disabled={added}
          accessibilityRole="button"
          accessibilityLabel={`Add dictation ${n} to ${fieldLabel}`}
        >
          <Text style={styles.btnOutlineText}>
            {added ? `Added to ${fieldLabel}` : `Add to ${fieldLabel}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rec: {
    backgroundColor: colors.errorContainer,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  recPaused: { backgroundColor: colors.surfaceContainerHigh },
  recHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.error },
  recTitle: { ...type.title, color: colors.onErrorContainer },
  wave: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, height: 44 },
  bar: { width: 4, borderRadius: 2, backgroundColor: colors.error },
  note: { ...type.label, color: colors.onSurfaceVariant },
  hint: { ...type.body, color: colors.onSurfaceVariant },
  transcript: { ...type.body, color: colors.onSurface },
  partial: { color: colors.onSurfaceVariant },
  buttons: { flexDirection: 'row', gap: spacing.sm },
  btn: {
    flex: 1,
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  btnOutline: { borderWidth: 1, borderColor: colors.outline, backgroundColor: colors.surface },
  btnOutlineText: { ...type.labelLarge, color: colors.primary },
  btnFilled: { backgroundColor: colors.primary },
  btnFilledText: { ...type.labelLarge, color: colors.onPrimary },
  saved: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.outlineVariant,
  },
  savedMeta: { ...type.label, color: colors.onSurfaceVariant },
});
