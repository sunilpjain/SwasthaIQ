import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type ScrollViewInstance,
  type NativeSyntheticEvent,
} from 'react-native';
import {
  dictationLanguages,
  dictationText,
  formatAudioDuration,
  type Dictation,
  type DictationSection,
  type DictationSegment,
} from '@swasthyaiq/shared';
import { useFocusEffect } from 'expo-router';
import { api, session as appSession } from '../auth/SessionProvider';
import { env } from '../config/env';
import FillStatus, { isFilling, STRUCTURE_POLL_MS, STRUCTURE_WAIT_MS } from '../consult/FillStatus';
import Card, { cardStyles } from '../patient/Card';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';
import { DictationSession, type DictationView, type SocketLike } from './dictation-session';
import { nearBottom } from './follow-scroll';
import { askMicPermission, nativeRecorder, recorderAvailable } from './pcm-recorder';

/**
 * DIG-56: live dictation on the consult screen. "Dictate" starts recording and streaming; the
 * words appear as the doctor speaks. Pause / Resume / Stop. The screen locking, a call or leaving
 * the app pauses it.
 *
 * DIG-59: after Stop the server splits the transcript into proposals (note fields, diagnoses,
 * tests, Rx lines, follow-up). The card says "Filling the note…" until they are ready, then offers
 * the review. If that fails, "Add to …" appends the transcript to the complaint field instead.
 */

/** DIG-60: the panel recording now, if any (one microphone, two consult pages). */
let recordingPanel: symbol | null = null;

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
  onStructured,
  onReview,
  section = 'history',
}: {
  visitId: string;
  /** DIG-60: the page this panel is on; it lists only the dictations made there. */
  section?: DictationSection;
  /** Bumped by the Dictate button: starts a new dictation when none is going. */
  startRequest: number;
  /** e.g. "Complaint & history". */
  fieldLabel: string;
  onAdd: (text: string) => void;
  /** Saves the draft (an empty one if nothing is typed yet), so the visit exists on the server. */
  ensureVisit: () => Promise<boolean>;
  onActiveChange?: (active: boolean) => void;
  /** DIG-59: proposals from a dictation are ready (refresh the "to review" banner). */
  onStructured?: () => void;
  /** Opens the review of waiting proposals. */
  onReview?: () => void;
}) {
  const [view, setView] = useState<DictationView | null>(null);
  const [saved, setSaved] = useState<Dictation[] | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const sessionRef = useRef<{ s: DictationSession; dispose: () => void } | null>(null);
  const handled = useRef(0);

  const load = useCallback(() => {
    api
      .dictations(visitId)
      // A server before DIG-60 sends no section: all were made on the Consult page.
      .then((list) => setSaved(list.filter((d) => (d.section ?? 'history') === section)))
      .catch(() => setSaved((prev) => prev ?? [])); // a visit not saved yet has none
  }, [visitId, section]);
  useEffect(load, [load]);

  // DIG-59: while a stopped dictation is being structured, check again every few seconds.
  const pending = (saved ?? []).filter((d) => d.structureStatus === 'pending').map((d) => d.id);
  const pendingKey = pending.join(',');
  const waitStarted = useRef<number | null>(null);
  const structured = useRef(new Set<string>());
  useEffect(() => {
    for (const d of saved ?? []) {
      if (d.structureStatus === 'done' && !structured.current.has(d.id)) {
        structured.current.add(d.id);
        onStructured?.();
      }
    }
  }, [saved, onStructured]);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!pendingKey) {
      waitStarted.current = null;
      setGaveUp(false);
      return;
    }
    waitStarted.current ??= Date.now();
    const left = STRUCTURE_WAIT_MS - (Date.now() - waitStarted.current);
    if (left <= 0) {
      setGaveUp(true);
      return;
    }
    const t = setTimeout(load, Math.min(STRUCTURE_POLL_MS, left));
    return () => clearTimeout(t);
  }, [pendingKey, saved, load]);

  const active = !!view && view.phase !== 'stopped' && view.phase !== 'failed' && view.phase !== 'idle';
  useEffect(() => onActiveChange?.(active), [active, onActiveChange]);

  // DIG-60: Consult and Orders & Rx each have a panel and both stay loaded. Leaving the page
  // pauses its dictation, and only one panel records at a time.
  const me = useRef(Symbol(section));
  useEffect(() => {
    if (active) recordingPanel = me.current;
    else if (recordingPanel === me.current) recordingPanel = null;
  }, [active]);
  useFocusEffect(
    useCallback(
      () => () => {
        sessionRef.current?.s.onInterrupted('background');
      },
      [],
    ),
  );

  const start = useCallback(async () => {
    if (sessionRef.current && active) return;
    if (recordingPanel && recordingPanel !== me.current) {
      Alert.alert(
        'Dictation is running on the other page',
        `Pause or stop it there first (${recordingPanel.description === 'orders' ? 'Orders & Rx' : 'Consult'}).`,
      );
      return;
    }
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
      section,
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
  }, [active, ensureVisit, load, visitId, section]);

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
  const recording = !!view && (active || view.phase === 'failed');
  // Nothing to show takes no room (an empty view would still add the page's gap).
  if (!recording && !finished.length) return null;

  return (
    <View style={{ gap: spacing.sm }}>
      {view && recording ? (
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
              gaveUp={gaveUp}
              onReview={onReview}
              added={added.has(d.id)}
              onAdd={() => {
                onAdd(dictationText(d.segments));
                setAdded((prev) => new Set(prev).add(d.id));
              }}
            />
          ))}
          <Text style={cardStyles.empty}>Dictated values go into the note only after you review them.</Text>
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
      {v.phase === 'recording' || v.phase === 'paused' ? (
        // Above the transcript, so a long dictation never pushes them off the screen.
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
      {recording ? <Waveform levels={v.levels} /> : null}
      {offline && v.phase !== 'stopping' ? (
        <Text style={styles.note}>
          {v.connection === 'connecting' ? 'Connecting…' : 'No connection'} · what you say is kept on this
          phone and sent when it reconnects
        </Text>
      ) : null}
      {v.notice ? <Text style={styles.note}>{v.notice}</Text> : null}
      <LiveTranscript segments={v.segments} partial={v.partial} />
    </View>
  );
}

/**
 * The words so far in a fixed-height box that follows the newest words, like a chat. Scrolling up
 * to reread stops the following; scrolling back to the bottom starts it again.
 */
function LiveTranscript({ segments, partial }: { segments: DictationSegment[]; partial: string }) {
  const ref = useRef<ScrollViewInstance>(null);
  const follow = useRef(true);
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    follow.current = nearBottom(contentOffset.y, layoutMeasurement.height, contentSize.height);
  };
  return (
    <ScrollView
      ref={ref}
      style={styles.liveBox}
      contentContainerStyle={styles.liveContent}
      nestedScrollEnabled
      onContentSizeChange={() => {
        if (follow.current) ref.current?.scrollToEnd({ animated: true });
      }}
      // Only the doctor's own scrolling decides whether to follow, not the automatic scrolls.
      onScrollEndDrag={settle}
      onMomentumScrollEnd={settle}
      accessibilityLabel="Transcript so far"
    >
      <Transcript segments={segments} partial={partial} />
    </ScrollView>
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
  gaveUp,
  onReview,
  added,
  onAdd,
}: {
  n: number;
  d: Dictation;
  fieldLabel: string;
  /** Structuring is taking too long: offer "Add to …" meanwhile. */
  gaveUp: boolean;
  onReview?: () => void;
  added: boolean;
  onAdd: () => void;
}) {
  const filling = isFilling(d.structureStatus, gaveUp);
  const filled = d.structureStatus === 'done';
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
      <FillStatus source="dictation" status={d.structureStatus} gaveUp={gaveUp} onReview={onReview} />
      {text && !filling && !filled ? (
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
  liveBox: { maxHeight: 200, borderRadius: radius.md, backgroundColor: colors.surface },
  liveContent: { padding: spacing.sm },
});
