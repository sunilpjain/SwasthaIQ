import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Crypto from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  specialtyOrDefault,
  SPECIALTY,
  type InvestigationOrder,
  type PatientDetail,
  type Specialty,
  type VisitDetail,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api, useSession } from '../auth/SessionProvider';
import Placeholder from '../components/Placeholder';
import { Accordion, AccordionBar } from '../ui/accordion';
import { firstToOpen, historyCards, orderCards } from './card-summaries';
import { setCurrentConsult, useCurrentConsult } from './current-consult';
import ProfileMenu from '../components/ProfileMenu';
import {
  FIELD,
  FOLLOW_UP_OPTIONS,
  GASTRO_FIELD,
  followUpDate,
  followUpLabel,
  GENERAL_EXAM_CHIPS,
  hasPhrase,
  INVESTIGATION_CHIPS,
  SYSTEMIC_ROWS,
  toggleInvestigation,
  VITALS,
  vitalWarning,
} from '@swasthyaiq/shared';
import { isSameDayEdit } from './amend';
import { forgetDraft, getDraft, keepDraft } from './draft-registry';
import { ageSex, asOptions, buildReview, signErrorCode } from '@swasthyaiq/shared';
import { ReviewBody, SignedBody, type SignState } from './ReviewBody';
import { DraftStore, saveStatusLine, type DraftState } from './draft-store';
import Chip from './Chip';
import DiagnosisSection from './DiagnosisSection';
import { suggestDiagnoses } from './icd10/suggestions';
import PhraseChips, { togglePhrase } from './PhraseChips';
import PickChips from '../pick-lists/PickChips';
import { phraseStats } from '../pick-lists/pick-lists';
import {
  allergyEntries,
  checkRx,
  doseNotes,
  doseWeight,
  overridesFor,
  pregnancyContext,
} from '@swasthyaiq/shared';
import RxSection, { cachedMedicines } from './rx/RxSection';
import ReportsCard from '../reports/ReportsCard';
import PhotosCard from '../photos/PhotosCard';
import ScansCard, { scanIntoVisit } from '../reports/ScansCard';
import DictationPanel from '../dictation/DictationPanel';
import { appendTranscript } from '@swasthyaiq/shared';
import StartFrom from './StartFrom';
import { markConsultStart, markRxStart, sinceConsultStart, sinceRxStart, track } from '../usage/usage';
import { doctorLabel } from '../patient/summary-view';
import {
  ALLERGY_CHIPS,
  endsWithDuration,
  toggleDuration,
  COMPLAINT_CHIPS,
  DURATION_CHIPS,
  FAMILY_SOCIAL_CHIPS,
  NO_KNOWN_ALLERGIES,
  PROCEDURE_CHIPS,
} from './pick-lists';
import { GastroExamCard, GastroPlanChips } from './GastroSections';
import PainCard from './PainSection';
import IpssCard from './IpssSection';
import UrologyCard from './UrologySection';
import LesionsCard from './LesionsSection';
import SkinSeverityCard from './SkinSeveritySection';
import GrowthCard from './GrowthSection';
import ImmunisationConsultCard from './ImmunisationSection';
import DevelopmentCard from './DevelopmentSection';
import PregnancyBadge from '../patient/PregnancyBadge';
import RecoveryCard from './RecoverySection';
import { SideTagChips } from './SideControls';
import {
  addEyeTag,
  addLineTag,
  eyeLineEnd,
  removeLineTag,
  SIDE_TAGS,
  taggedLines,
  tagLineEnd,
  type EyeSide,
} from '@swasthyaiq/shared';
import {
  DilatationCard,
  ExamCard,
  EyeTagChips,
  GlassesCard,
  IopCard,
  PurposeCard,
  SurgeryCard,
  VisionCard,
} from './EyeSections';
import FieldBox, { SourceBadge, type CursorRequest } from './FieldBox';
import Card, { cardStyles } from '../patient/Card';
import { queueStore } from '../queue/queue-instance';
import { istTime } from '../queue/queue-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

type Load =
  | { status: 'loading' }
  | { status: 'error'; offline: boolean }
  | { status: 'ready'; patient: PatientDetail; draft: DraftStore; editing: VisitDetail | null };

/** Today's draft by this doctor for this patient, if one was started earlier. */
async function openDraft(
  patientId: string,
  myUserId: string,
): Promise<{ patient: PatientDetail; draft: DraftStore }> {
  const patient = await api.patient(patientId);
  const kept = getDraft(patientId);
  if (kept) return { patient, draft: kept };
  const existing = patient.visits.find((v) => v.status === 'draft' && v.doctorId === myUserId);
  const draft = existing
    ? new DraftStore(api, { visitId: existing.id, patientId, existing: await api.visit(existing.id) })
    : new DraftStore(api, { visitId: Crypto.randomUUID(), patientId });
  keepDraft(patientId, draft);
  return { patient, draft };
}

/** Registry key of an edit after signing, so both tabs share one edit (DIG-97/102). */
export const editKey = (visitId: string) => `edit:${visitId}`;

/** DIG-97: a signed visit reopened in the form, pre-filled with its latest version. */
async function openEdit(
  patientId: string,
  visitId: string,
  myUserId: string,
): Promise<{ patient: PatientDetail; draft: DraftStore; editing: VisitDetail }> {
  const [patient, visit] = await Promise.all([api.patient(patientId), api.visit(visitId)]);
  if (visit.status !== 'signed' || visit.doctorId !== myUserId) {
    throw new ApiError(403, 'not_your_visit', 'Only the doctor who signed it can edit this visit');
  }
  const kept = getDraft(editKey(visitId));
  if (kept && kept.state.status === 'editing') return { patient, draft: kept, editing: visit };
  const draft = new DraftStore(api, { visitId, patientId, existing: visit, edit: true });
  keepDraft(editKey(visitId), draft);
  return { patient, draft, editing: visit };
}

export type ConsultPart = 'history' | 'orders';

const PART_LABEL: Record<ConsultPart, string> = { history: 'Consult', orders: 'Orders & Rx' };

/**
 * The consult, split over two tabs (DIG-102, hi-fi screens 4 and 8): "history" is the Consult tab
 * (complaints, history, examination); "orders" is the Rx tab (diagnosis, investigations,
 * medicines, plan, advice, follow-up, then review and sign). Both edit the same draft.
 */
export default function ConsultWorkspace({ part }: { part: ConsultPart }) {
  const params = useLocalSearchParams<{ id?: string; edit?: string }>();
  const current = useCurrentConsult();
  // Opened with a patient (new params): that consult becomes current. Otherwise — the tab bar,
  // or old params a tab kept — follow the current consult, so both tabs show the same patient.
  const key = params.id ? `${params.id}|${params.edit ?? ''}` : null;
  const applied = useRef<string | null>(null);
  const fresh = key !== null && key !== applied.current;
  const id = fresh ? params.id : current?.patientId;
  const edit = (fresh ? params.edit : current?.editVisitId) || undefined;
  useEffect(() => {
    if (!key || key === applied.current) return;
    applied.current = key;
    setCurrentConsult({ patientId: params.id!, editVisitId: params.edit || null });
  }, [key, params.id, params.edit]);
  const router = useRouter();
  const { me } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [state, setState] = useState<DraftState | null>(null);
  const [newTest, setNewTest] = useState('');
  // DIG-95: edit the note, review it, then sign.
  const [mode, setMode] = useState<'edit' | 'review' | 'signed'>('edit');
  const [sign, setSign] = useState<SignState>({ status: 'idle' });
  const [signedAt, setSignedAt] = useState('');
  // DIG-97: the version just saved, and the reason typed for an edit after the signing day.
  const [savedVersion, setSavedVersion] = useState(1);
  const [reason, setReason] = useState('');
  const [needReason, setNeedReason] = useState(false);
  // DIG-56: the Dictate button bumps this; the panel says when a dictation is going.
  const [dictateRequest, setDictateRequest] = useState(0);
  const [dictating, setDictating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  // DIG-101: where an eye chip asks the complaint box to put its cursor.
  const [complaintCursor, setComplaintCursor] = useState<CursorRequest | null>(null);
  const [proceduresCursor, setProceduresCursor] = useState<CursorRequest | null>(null);
  const amendmentId = useRef<string | null>(null);
  // Re-run the Rx checks once the medicine catalogue has loaded (DIG-71).
  const [, setCatalogueReady] = useState(0);
  useEffect(() => {
    setMode('edit');
    setSign({ status: 'idle' });
    setReason('');
    setNeedReason(false);
    setSavedVersion(1);
    amendmentId.current = null;
  }, [id, edit]);

  const start = useCallback(async () => {
    if (!id || !me) return;
    setLoad({ status: 'loading' });
    try {
      if (edit) {
        const { patient, draft, editing } = await openEdit(id, edit, me.id);
        setState(draft.state);
        setLoad({ status: 'ready', patient, draft, editing });
      } else {
        const { patient, draft } = await openDraft(id, me.id);
        setState(draft.state);
        setLoad({ status: 'ready', patient, draft, editing: null });
      }
    } catch (e) {
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [id, edit, me]);

  useEffect(() => {
    void start();
  }, [start]);

  const draft = load.status === 'ready' ? load.draft : null;
  // DIG-42: when this visit's consult started, and when its first Rx line was added.
  const visitKey = state?.visitId;
  const rxCount = state?.rxLines.length ?? 0;
  useEffect(() => {
    if (visitKey) markConsultStart(visitKey);
  }, [visitKey]);
  useEffect(() => {
    if (visitKey) markRxStart(visitKey, rxCount);
  }, [visitKey, rxCount]);
  useEffect(() => (draft ? draft.subscribe(setState) : undefined), [draft]);

  // DIG-55: dictated or scanned values waiting for the doctor (drafts only; edits of a signed
  // visit take no proposals). Checked whenever the consult comes back into view.
  const [waiting, setWaiting] = useState(0);
  /** Bumped when a dictation (DIG-59) or a scan (DIG-64) has been turned into proposals, to check again. */
  const [proposalsTick, setProposalsTick] = useState(0);
  const draftVisit = load.status === 'ready' && !load.editing ? state?.visitId : undefined;
  useFocusEffect(
    useCallback(() => {
      if (!draftVisit) return;
      let live = true;
      api
        .proposals(draftVisit)
        .then((list) => live && setWaiting(list.length))
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, [draftVisit, proposalsTick]),
  );

  // Save straight away when the doctor leaves the screen or the app goes to the background.
  useFocusEffect(
    useCallback(() => {
      const sub = AppState.addEventListener('change', (s) => {
        if (s !== 'active') void draft?.flush();
      });
      return () => {
        sub.remove();
        void draft?.flush();
      };
    }, [draft]),
  );

  if (!id) {
    return (
      <Placeholder title={PART_LABEL[part]} sprint="the Queue tab">
        <Text style={cardStyles.empty}>
          No consult is open. Start one from the queue or a patient summary.
        </Text>
        <Pressable
          style={styles.outlineButton}
          onPress={() => router.navigate('/')}
          accessibilityRole="button"
        >
          <Text style={styles.outlineText}>Go to the queue</Text>
        </Pressable>
      </Placeholder>
    );
  }
  if (load.status === 'loading' || !state || !me) {
    if (load.status === 'error') {
      return (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>
            {load.offline ? 'No connection' : 'Could not open the consult'}
          </Text>
          <Text style={cardStyles.empty}>Nothing was lost.</Text>
          <Pressable style={styles.outlineButton} onPress={() => void start()} accessibilityRole="button">
            <Text style={styles.outlineText}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (load.status !== 'ready') return null;

  const d = load.draft;
  const p = load.patient.patient;
  const now = new Date();
  const readOnly = state.status === 'signed';
  const editing = load.editing;
  const sameDay = editing ? isSameDayEdit(editing.signedAt, now) : true;
  const askReason = !!editing && (!sameDay || needReason);
  // DIG-122: a child's doses are checked against this visit's weight, else one from the last 30 days.
  const visitDay = editing?.visitDate ?? followUpDate(0, now);
  const child =
    p.ageYears < 18 ? { weightKg: doseWeight(d.value(FIELD.weight), load.patient.growth, visitDay) } : null;
  // DIG-71: advisory checks against the allergies and the other doctor's current Rx.
  const rxWarnings = checkRx({
    lines: state.rxLines,
    catalogue: cachedMedicines(),
    allergies: allergyEntries(p.allergies, d.value(FIELD.allergies)),
    otherRx: load.patient.currentMedicines
      .filter((r) => r.doctorId !== me.id)
      .map((r) => ({ by: doctorLabel(r.doctorId, r.doctorName, me.id), lines: r.lines })),
    // DIG-126: pregnant (weeks on the visit day) or breastfeeding, whatever the specialty.
    pregnancy: pregnancyContext(load.patient.pregnancy, visitDay),
    child,
  });
  const rxDoseNotes = doseNotes(state.rxLines, cachedMedicines(), child);
  const field = (key: string) => state.fields[key];
  // DIG-103: what each folded card shows.
  // DIG-115: a doctor with no known specialty gets the general screens, never gastro.
  const specialty: Specialty = specialtyOrDefault(me.specialty);
  const layout = SPECIALTY[specialty].layout;
  const cards = part === 'history' ? historyCards(specialty, state) : orderCards(specialty, state, now);
  const entry = queueStore.state.entries.find((e) => e.patient.id === p.id);
  const tests = INVESTIGATION_CHIPS[specialty];
  const extraTests = state.investigations.filter(
    (t) => !tests.some((c) => c.testName.toLowerCase() === t.testName.toLowerCase()),
  );
  const generalExam = d.value(FIELD.generalExam);
  const eye = layout === 'eye';

  const text = (key: string, label: string, placeholder?: string, cursor?: CursorRequest | null) => (
    <FieldBox
      label={label}
      value={d.value(key)}
      source={field(key)?.source}
      onChange={(v) => d.setField(key, v)}
      placeholder={placeholder}
      editable={!readOnly}
      cursor={cursor}
    />
  );

  /** DIG-124: a side chip starts a "Right: " procedure line, the same way as eye complaints. */
  function tagProcedure(tag: string) {
    const tags = SIDE_TAGS.body;
    const text = d.value(FIELD.procedures);
    // A second tap on a selected side takes it off; words typed on that line stay.
    if (taggedLines(text, tags).has(tag)) {
      d.setField(FIELD.procedures, removeLineTag(text, tag, tags));
      return;
    }
    const next = addLineTag(text, tag, tags);
    d.setField(FIELD.procedures, next);
    const at = tagLineEnd(next, tag, tags);
    if (at !== null) setProceduresCursor((c) => ({ at, n: (c?.n ?? 0) + 1 }));
  }

  /** DIG-101: an eye chip starts that eye's line if needed, then puts the cursor at its end. */
  function tagEye(eye: EyeSide) {
    const next = addEyeTag(d.value(FIELD.complaint), eye);
    d.setField(FIELD.complaint, next);
    const at = eyeLineEnd(next, eye);
    if (at !== null) setComplaintCursor((c) => ({ at, n: (c?.n ?? 0) + 1 }));
  }

  /** DIG-99: a picked allergy also goes onto the patient's list (shown on every screen). */
  async function addAllergy(name: string) {
    if (name === NO_KNOWN_ALLERGIES || p.allergies.some((a) => a.toLowerCase() === name.toLowerCase()))
      return;
    try {
      const { allergies } = await api.addAllergy(p.id, name);
      setLoad((l) =>
        l.status === 'ready'
          ? { ...l, patient: { ...l.patient, patient: { ...l.patient.patient, allergies } } }
          : l,
      );
    } catch {
      Alert.alert(
        'Allergy not added to the list',
        'It is in the note. Try picking it again when you are online.',
      );
    }
  }

  const vitalsCard = (
    <Card id="vitals" title="Vitals">
      <View style={styles.vitals}>
        {VITALS.map((v) => {
          const value = d.value(v.key);
          const warning = vitalWarning(v.key, value);
          return (
            <View key={v.key} style={[styles.vital, warning && { borderColor: colors.warning }]}>
              <Text style={styles.vitalLabel}>
                {v.label} <Text style={styles.vitalUnit}>{v.unit}</Text>
              </Text>
              <TextInput
                style={styles.vitalInput}
                value={value}
                onChangeText={(t) => d.setField(v.key, t)}
                keyboardType={v.keyboard}
                maxLength={v.maxLength}
                placeholder={v.placeholder}
                placeholderTextColor={colors.onSurfaceVariant}
                editable={!readOnly}
                accessibilityLabel={`${v.label} in ${v.unit}`}
              />
              {warning ? <Text style={styles.vitalWarning}>{warning}</Text> : null}
            </View>
          );
        })}
      </View>
      {Object.keys(state.fields).some((k) => k.startsWith('vitals.')) ? <SourceBadge source="typed" /> : null}
    </Card>
  );

  /**
   * Saves anything unsaved, then signs. If the save or the sign fails, nothing is lost: the note
   * stays a draft and the patient stays In consult (hi-fi state S9).
   */
  async function signNow() {
    setSign({ status: 'signing' });
    const failed = (status: number, code: string) => {
      track({
        type: 'app.error',
        code: signErrorCode(status, code),
        screen: 'sign',
        visitId: d.state.visitId,
      });
      setSign({
        status: 'failed',
        code: signErrorCode(status, code),
        at: istTime(new Date().toISOString()),
        offline: code === 'network' || d.state.status === 'offline',
      });
    };
    await d.flush();
    if (d.state.unsaved > 0) {
      failed(0, d.state.status === 'offline' ? 'network' : 'not_saved');
      return;
    }
    try {
      const v = await api.signVisit(d.state.visitId, { overrides: overridesFor(rxWarnings) });
      // DIG-107: count the phrases typed, on this phone only, for "Add to my list?".
      phraseStats.record(d.state.visitId, {
        complaints: [d.value(FIELD.complaint)],
        procedures: [d.value(FIELD.procedures)],
        allergies: [d.value(FIELD.allergies)],
        family_social: [d.value(FIELD.familySocial)],
        general_exam: [d.value(FIELD.generalExam)],
        pa_findings: [d.value(GASTRO_FIELD.perAbdomen)],
        rx_timing: d.state.rxLines.map((l) => l.timing ?? ''),
      });
      d.markSigned();
      forgetDraft(p.id);
      if (d.state.rxLines.length) {
        track({
          type: 'rx.completed',
          visitId: d.state.visitId,
          count: d.state.rxLines.length,
          seconds: sinceRxStart(d.state.visitId),
        });
      }
      void queueStore.refresh();
      setSignedAt(v.signedAt ? istTime(v.signedAt) : istTime(new Date().toISOString()));
      setMode('signed');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'sign_blocked') {
        const problems = Array.isArray(e.details.problems) ? (e.details.problems as { code: string }[]) : [];
        setSign({
          status: 'blocked',
          problems: problems.map((x) =>
            x.code === 'no_diagnosis'
              ? 'Add at least one diagnosis (ICD-10 or Misc).'
              : x.code === 'rx_eye_missing'
                ? 'Choose the eye (OD, OS or OU) for every eye medicine.'
                : x.code === 'proposals_pending'
                  ? 'Review the dictated or scanned values: accept, edit or reject.'
                  : 'Confirm the dictated or scanned values.',
          ),
        });
      } else if (e instanceof ApiError) {
        failed(e.status, e.code);
      } else {
        failed(0, 'unknown');
      }
    }
  }

  /** DIG-97: saves the changes as the next version. The same id is reused on a retry. */
  async function saveEdit() {
    if (!editing) return;
    amendmentId.current ??= Crypto.randomUUID();
    const input = d.amendment(amendmentId.current, askReason ? reason : undefined);
    if (input?.rxLines?.some((l) => l.route === 'eye' && !l.eye)) {
      Alert.alert('Choose the eye', 'Pick OD, OS or OU for every eye medicine, then save.');
      return;
    }
    if (input && rxWarnings.length) input.overrides = overridesFor(rxWarnings);
    if (!input) {
      Alert.alert('Nothing changed', 'Change the note, then save it as a new version.');
      return;
    }
    setSavingEdit(true);
    try {
      const v = await api.amendVisit(editing.id, input);
      d.markSigned();
      forgetDraft(editKey(editing.id));
      amendmentId.current = null;
      setSavedVersion(v.version);
      setSignedAt(istTime(v.editedAt ?? new Date().toISOString()));
      setMode('signed');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'reason_required') {
        setNeedReason(true);
        Alert.alert(
          'Reason needed',
          'This visit was signed on an earlier day. Type a reason for the change.',
        );
      } else {
        const offline = e instanceof ApiError && e.code === 'network';
        Alert.alert(
          offline ? 'No connection' : 'Edit not saved',
          'Nothing was lost. The signed note is unchanged; try Save again.',
        );
      }
    } finally {
      setSavingEdit(false);
    }
  }

  const visitId = d.state.visitId;

  /**
   * DIG-86: back from Orders & Rx goes to the Consult tab (history and examination) of the same
   * visit; back from the Consult tab goes to the patient summary.
   */
  const goBack = () => {
    if (part === 'orders') router.navigate({ pathname: '/consult', params: { id: p.id, edit: edit ?? '' } });
    else router.navigate({ pathname: '/patient', params: { id: p.id } });
  };

  /** DIG-73: save what is typed, then show the draft's A4. */
  async function previewA4() {
    await d.flush();
    if (d.state.unsaved > 0) {
      Alert.alert('Not saved yet', 'The preview needs the note saved. Try again when you are online.');
      return;
    }
    router.push({ pathname: '/summary', params: { visitId } });
  }
  const editAgain = () => {
    if (edit === visitId) {
      setMode('edit');
      void start();
    } else {
      router.navigate({ pathname: '/rx', params: { id: p.id, edit: visitId } });
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="height">
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Pressable
            onPress={goBack}
            style={styles.back}
            accessibilityRole="button"
            accessibilityLabel={part === 'orders' ? 'Back to the consult' : 'Back to the patient summary'}
          >
            <Text style={styles.backText}>←</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} accessibilityRole="header">
              {p.fullName} · {ageSex(p)}
            </Text>
            <Text style={styles.headerSub}>
              {mode === 'signed'
                ? 'Signed'
                : editing
                  ? `Editing v${editing.version}`
                  : mode === 'edit'
                    ? PART_LABEL[part]
                    : 'Review'}
            </Text>
          </View>
          <ProfileMenu variant="kebab" />
        </View>
        <Text style={[styles.headerSub, styles.indent]}>
          {p.allergies.length ? `Allergy: ${p.allergies.join(', ')}` : 'No known allergies'}
          {entry ? ` · Appt ${istTime(entry.appointmentAt)}` : ''}
        </Text>
        <PregnancyBadge status={load.patient.pregnancy} indent={MIN_TAP + spacing.sm} />
      </View>

      {mode === 'review' ? (
        <ReviewBody
          review={buildReview({
            specialty,
            fields: state.fields,
            diagnoses: state.diagnoses,
            investigations: state.investigations,
            rxLines: state.rxLines,
            rxWarnings: rxWarnings.map((w) => w.text),
            followUp: state.followUp,
            knownAllergies: p.allergies,
            now,
            pendingProposals: waiting,
          })}
          sign={sign}
          onEdit={() => {
            setSign({ status: 'idle' });
            setMode('edit');
          }}
          onSign={() => void signNow()}
          onPreview={() => void previewA4()}
        />
      ) : mode === 'signed' ? (
        <SignedBody
          signedAt={signedAt}
          version={savedVersion}
          onEditNote={editAgain}
          onSummary={() => router.push({ pathname: '/summary', params: { visitId } })}
          feedbackVisitId={visitId}
          onQueue={() => router.navigate('/')}
          onPatient={() => router.navigate({ pathname: '/patient', params: { id: p.id } })}
        />
      ) : (
        <>
          <Accordion
            key={`${part}-${specialty}`}
            screen={`consult-${part}-${specialty}`}
            cards={cards}
            initialOpen={firstToOpen(cards)}
          >
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              {editing ? (
                <View style={styles.editBanner} accessibilityRole="alert">
                  <Text style={styles.editTitle}>
                    Editing version {editing.version} · saves as version {editing.version + 1}
                  </Text>
                  <Text style={styles.editBody}>
                    {sameDay && !needReason
                      ? 'Same-day edit: no reason needed until midnight.'
                      : 'Signed on an earlier day: give a reason for the change.'}{' '}
                    The signed version is kept.
                  </Text>
                  {askReason && part === 'orders' ? (
                    <TextInput
                      style={styles.reasonInput}
                      value={reason}
                      onChangeText={setReason}
                      placeholder="Reason, e.g. lab report came back"
                      placeholderTextColor={colors.onSurfaceVariant}
                      maxLength={500}
                      accessibilityLabel="Reason for the change"
                    />
                  ) : null}
                </View>
              ) : part === 'history' ? (
                <>
                  <View style={styles.modes}>
                    <ModeButton
                      label="Dictate"
                      selected={dictating}
                      // DIG-56: into a draft only (an edit of a signed visit is saved as an amendment).
                      disabled={readOnly || !!editing}
                      onPress={() => setDictateRequest((n) => n + 1)}
                    />
                    <ModeButton
                      label="Scan"
                      // DIG-62: pages go with the draft; their text is read in a later update (DIG-63).
                      disabled={readOnly || !!editing}
                      onPress={() => void scanIntoVisit(p.id, state.visitId, () => d.ensureSaved())}
                    />
                    <ModeButton label="Type" selected={!dictating} />
                  </View>
                  {!readOnly && !editing ? (
                    <DictationPanel
                      visitId={state.visitId}
                      startRequest={dictateRequest}
                      fieldLabel={eye ? 'Main complaints & history' : 'Complaint & history'}
                      onAdd={(text) =>
                        d.setField(FIELD.complaint, appendTranscript(d.value(FIELD.complaint), text))
                      }
                      ensureVisit={() => d.ensureSaved()}
                      onStructured={() => setProposalsTick((n) => n + 1)}
                      onReview={() =>
                        router.push({
                          pathname: '/proposals',
                          params: { visitId: state.visitId, patientId: p.id },
                        })
                      }
                      onActiveChange={setDictating}
                    />
                  ) : null}
                  <ScansCard
                    patientId={p.id}
                    visitId={state.visitId}
                    hideWhenEmpty
                    onStructured={() => setProposalsTick((n) => n + 1)}
                    onReview={
                      !readOnly && !editing
                        ? () =>
                            router.push({
                              pathname: '/proposals',
                              params: { visitId: state.visitId, patientId: p.id },
                            })
                        : undefined
                    }
                  />
                  {!readOnly ? (
                    <StartFrom
                      d={d}
                      username={me.username}
                      lastVisit={
                        load.patient.visits.find(
                          (v) => v.doctorId === me.id && v.status === 'signed' && v.id !== state.visitId,
                        ) ?? null
                      }
                    />
                  ) : null}
                </>
              ) : !readOnly ? (
                // DIG-60: Dictate works here the same as on Consult (Scan stays on Consult).
                <>
                  <View style={styles.modes}>
                    <ModeButton
                      label="Dictate"
                      selected={dictating}
                      onPress={() => setDictateRequest((n) => n + 1)}
                    />
                    <ModeButton label="Type" selected={!dictating} />
                  </View>
                  <DictationPanel
                    visitId={state.visitId}
                    section="orders"
                    startRequest={dictateRequest}
                    fieldLabel="Plan"
                    onAdd={(text) => d.setField(FIELD.plan, appendTranscript(d.value(FIELD.plan), text))}
                    ensureVisit={() => d.ensureSaved()}
                    onStructured={() => setProposalsTick((n) => n + 1)}
                    onReview={() =>
                      router.push({
                        pathname: '/proposals',
                        params: { visitId: state.visitId, patientId: p.id },
                      })
                    }
                    onActiveChange={setDictating}
                  />
                </>
              ) : null}

              {waiting > 0 && !readOnly ? (
                <Pressable
                  style={styles.proposalsBanner}
                  onPress={() =>
                    router.push({
                      pathname: '/proposals',
                      params: { visitId: state.visitId, patientId: p.id },
                    })
                  }
                  accessibilityRole="button"
                >
                  <Text style={styles.proposalsText}>
                    {waiting} dictated or scanned value{waiting === 1 ? '' : 's'} to review ›
                  </Text>
                </Pressable>
              ) : null}

              {/* The save status shares the row with Open all · Close all. */}
              <AccordionBar
                leading={
                  editing ? null : (
                    <Text style={styles.caption} numberOfLines={1}>
                      {saveStatusLine(state, istTime)}
                    </Text>
                  )
                }
              />

              {part === 'history' ? (
                <>
                  {eye ? <PurposeCard d={d} readOnly={readOnly} /> : null}

                  <Card
                    id="complaint"
                    title={eye ? 'Main complaints & history' : 'Chief complaint & history'}
                  >
                    {eye ? (
                      <EyeTagChips readOnly={readOnly} complaint={d.value(FIELD.complaint)} onTag={tagEye} />
                    ) : null}
                    <PhraseChips
                      d={d}
                      field={FIELD.complaint}
                      list="complaints"
                      options={COMPLAINT_CHIPS[specialty]}
                      readOnly={readOnly}
                    />
                    <PhraseChips
                      d={d}
                      field={FIELD.complaint}
                      list="duration"
                      options={DURATION_CHIPS}
                      readOnly={readOnly}
                      label="Duration"
                      isOn={endsWithDuration}
                      toggle={toggleDuration}
                    />
                    {text(
                      FIELD.complaint,
                      eye ? 'Complaint and history (per eye)' : 'Complaint and history',
                      eye
                        ? 'OS: blurred vision for 6 months, gradual, worsening'
                        : 'What brings the patient, since when, how it has changed',
                      complaintCursor,
                    )}
                  </Card>

                  <Card id="history" title="Health history">
                    {text(
                      FIELD.pastMedical,
                      'Past medical history',
                      'e.g. Type 2 diabetes for 8 years, on metformin',
                    )}
                    {SPECIALTY[specialty].sides === 'body' ? (
                      <SideTagChips
                        sideStyle="body"
                        label="Side · tap to start a line, tap again to remove"
                        text={d.value(FIELD.procedures)}
                        onTag={tagProcedure}
                        readOnly={readOnly}
                      />
                    ) : null}
                    <PhraseChips
                      d={d}
                      field={FIELD.procedures}
                      list="procedures"
                      options={PROCEDURE_CHIPS[specialty]}
                      readOnly={readOnly}
                    />
                    {text(FIELD.procedures, 'Past procedures and surgeries', undefined, proceduresCursor)}
                    <Text style={styles.known}>
                      Known allergies: {p.allergies.length ? p.allergies.join(', ') : 'none recorded'}
                    </Text>
                    <PhraseChips
                      d={d}
                      field={FIELD.allergies}
                      list="allergies"
                      options={ALLERGY_CHIPS}
                      readOnly={readOnly}
                      onPick={(a) => void addAllergy(a)}
                    />
                    {text(FIELD.allergies, 'Allergy (anything new or more detail)')}
                    <PhraseChips
                      d={d}
                      field={FIELD.familySocial}
                      list="family_social"
                      options={FAMILY_SOCIAL_CHIPS}
                      readOnly={readOnly}
                    />
                    {text(
                      FIELD.familySocial,
                      'Family and social history',
                      'e.g. Father diabetic; non-smoker; no alcohol',
                    )}
                  </Card>

                  {/* DIG-65: reports the patient brought; added here, they are linked to this visit. */}
                  <ReportsCard patientId={p.id} visitId={state.visitId} canAdd />

                  {!eye ? vitalsCard : null}
                  {SPECIALTY[specialty].growth ? (
                    <GrowthCard
                      d={d}
                      readOnly={readOnly}
                      patient={p}
                      date={editing?.visitDate ?? followUpDate(0, now)}
                    />
                  ) : null}
                  {SPECIALTY[specialty].immunisation ? (
                    <ImmunisationConsultCard
                      d={d}
                      readOnly={readOnly}
                      patient={p}
                      initial={load.patient.immunisations}
                      date={editing?.visitDate ?? followUpDate(0, now)}
                    />
                  ) : null}
                  {SPECIALTY[specialty].development ? (
                    <DevelopmentCard
                      d={d}
                      readOnly={readOnly}
                      patient={p}
                      entries={load.patient.development}
                      date={editing?.visitDate ?? followUpDate(0, now)}
                    />
                  ) : null}
                  {SPECIALTY[specialty].painScore ? <PainCard d={d} readOnly={readOnly} /> : null}
                  {SPECIALTY[specialty].ipss ? <IpssCard d={d} readOnly={readOnly} /> : null}
                  {SPECIALTY[specialty].recovery ? (
                    <RecoveryCard
                      d={d}
                      readOnly={readOnly}
                      patientId={p.id}
                      progress={load.patient.recovery}
                      visitDate={editing?.visitDate ?? followUpDate(0, now)}
                      onPlanChanged={(recovery) =>
                        setLoad((l) =>
                          l.status === 'ready' ? { ...l, patient: { ...l.patient, recovery } } : l,
                        )
                      }
                    />
                  ) : null}

                  {eye ? (
                    <>
                      <VisionCard d={d} readOnly={readOnly} />
                      <IopCard d={d} readOnly={readOnly} />
                      <ExamCard d={d} readOnly={readOnly} />
                      <DilatationCard d={d} readOnly={readOnly} />
                      <PhotosCard
                        patientId={p.id}
                        visitId={state.visitId}
                        specialty={specialty}
                        canAdd={!readOnly}
                        ensureVisit={() => d.ensureSaved()}
                      />
                    </>
                  ) : (
                    <>
                      <Card id="general" title="General examination">
                        <PickChips
                          list="general_exam"
                          defaults={asOptions(GENERAL_EXAM_CHIPS)}
                          label="Tap to add"
                          readOnly={readOnly}
                          selected={(o) => hasPhrase(generalExam, o.phrase)}
                          onPick={(o) => d.setField(FIELD.generalExam, togglePhrase(generalExam, o.phrase))}
                        />
                        {text(FIELD.generalExam, 'General examination notes')}
                      </Card>

                      {layout === 'gastro' ? (
                        <GastroExamCard d={d} readOnly={readOnly} />
                      ) : (
                        <>
                          {/* DIG-135: local examination on its own, then one box per system. */}
                          <Card id="local" title="Local examination">
                            {text(FIELD.localExam, 'Local examination', 'The affected part, with the side')}
                          </Card>
                          <Card id="systemic" title="Systemic examination">
                            {/* Visits recorded before DIG-135 kept local and systemic findings in one box. */}
                            {d.value(FIELD.systemicExam)
                              ? text(FIELD.systemicExam, 'Systemic and local examination (earlier entry)')
                              : null}
                            {SYSTEMIC_ROWS.map((r) => (
                              <View key={r.key}>{text(r.key, r.label, 'NAD')}</View>
                            ))}
                          </Card>
                        </>
                      )}
                      {SPECIALTY[specialty].urologyFindings ? (
                        <UrologyCard d={d} readOnly={readOnly} />
                      ) : null}
                      {SPECIALTY[specialty].lesions ? <LesionsCard d={d} readOnly={readOnly} /> : null}
                      {SPECIALTY[specialty].skinSeverity ? (
                        <SkinSeverityCard d={d} readOnly={readOnly} />
                      ) : null}
                      <PhotosCard
                        patientId={p.id}
                        visitId={state.visitId}
                        specialty={specialty}
                        canAdd={!readOnly}
                        ensureVisit={() => d.ensureSaved()}
                      />
                    </>
                  )}

                  {eye ? vitalsCard : null}
                </>
              ) : (
                <>
                  <Card id="diagnosis" title="Assessment & diagnosis">
                    <DiagnosisSection
                      diagnoses={state.diagnoses}
                      onChange={(list) => d.setDiagnoses(list)}
                      specialty={specialty}
                      today={followUpDate(0, now)}
                      readOnly={readOnly}
                      suggestions={suggestDiagnoses({
                        specialty,
                        fields: state.fields,
                        conditions: load.patient.conditions,
                        visits: load.patient.visits,
                        chosen: state.diagnoses,
                        myUserId: me.id,
                      })}
                    />
                    {text(FIELD.assessment, 'Assessment', 'e.g. Likely GERD; rule out gallstones')}
                  </Card>

                  {eye ? <SurgeryCard d={d} readOnly={readOnly} /> : null}

                  <Card id="medication" title="Medication order">
                    <RxSection
                      lines={state.rxLines}
                      onChange={(list) => d.setRxLines(list)}
                      lastRx={
                        load.patient.currentMedicines.find(
                          (r) => r.doctorId === me.id && r.visitId !== state.visitId,
                        )?.lines ?? []
                      }
                      visitDate={editing?.visitDate ?? followUpDate(0, now)}
                      readOnly={readOnly}
                      warnings={rxWarnings}
                      doseNotes={rxDoseNotes}
                      onCatalogue={() => setCatalogueReady((n) => n + 1)}
                      sides={SPECIALTY[specialty].sides}
                    />
                  </Card>
                  {eye ? <GlassesCard d={d} readOnly={readOnly} /> : null}

                  <Card id="plan" title="Plan">
                    <Text style={styles.chipLabel}>Investigations</Text>
                    <View style={styles.chips}>
                      {[...tests, ...extraTests].map((t) => (
                        <Chip
                          key={t.testName}
                          label={t.testName}
                          disabled={readOnly}
                          selected={state.investigations.some(
                            (s) => s.testName.toLowerCase() === t.testName.toLowerCase(),
                          )}
                          onPress={() => d.setInvestigations(toggleInvestigation(state.investigations, t))}
                        />
                      ))}
                    </View>
                    {!readOnly ? (
                      <View style={styles.addRow}>
                        <TextInput
                          style={[styles.addInput]}
                          value={newTest}
                          onChangeText={setNewTest}
                          placeholder="Another test"
                          placeholderTextColor={colors.onSurfaceVariant}
                          maxLength={120}
                          accessibilityLabel="Add another test"
                        />
                        <Pressable
                          style={[styles.outlineButton, !newTest.trim() && { opacity: 0.5 }]}
                          disabled={!newTest.trim()}
                          onPress={() => {
                            const t: InvestigationOrder = { testName: newTest.trim(), testCode: null };
                            if (
                              !state.investigations.some(
                                (s) => s.testName.toLowerCase() === t.testName.toLowerCase(),
                              )
                            ) {
                              d.setInvestigations([...state.investigations, t]);
                            }
                            setNewTest('');
                          }}
                          accessibilityRole="button"
                        >
                          <Text style={styles.outlineText}>+ Add</Text>
                        </Pressable>
                      </View>
                    ) : null}
                    {layout === 'gastro' ? <GastroPlanChips d={d} readOnly={readOnly} /> : null}
                    {text(
                      FIELD.plan,
                      eye ? 'Action plan' : 'Plan',
                      eye
                        ? 'e.g. Continue timolol OD; pre-op work-up for OS cataract'
                        : 'e.g. Medical management; review with reports',
                    )}
                    {text(FIELD.advice, 'Advice', 'e.g. Small meals; avoid late dinner')}
                    <Text style={styles.chipLabel}>{eye ? 'Review after' : 'Follow-up'}</Text>
                    <View style={styles.chips}>
                      {FOLLOW_UP_OPTIONS.map((o) => {
                        const date = followUpDate(o.days, now);
                        return (
                          <Chip
                            key={o.id}
                            label={o.label}
                            disabled={readOnly}
                            selected={state.followUp === date}
                            onPress={() => d.setFollowUp(state.followUp === date ? null : date)}
                          />
                        );
                      })}
                    </View>
                    <Text style={styles.followUp}>
                      {state.followUp ? followUpLabel(state.followUp, now) : 'No follow-up set'}
                    </Text>
                  </Card>
                </>
              )}
            </ScrollView>
          </Accordion>

          {part === 'history' ? (
            <View style={styles.actions}>
              <Pressable
                style={[styles.outlineButton, { flex: 1 }]}
                onPress={() => void d.flush()}
                disabled={readOnly || !!editing}
                accessibilityRole="button"
              >
                <Text style={styles.outlineText}>{editing ? 'Saved with the edit' : 'Save draft'}</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryButton, { flex: 1.7 }]}
                onPress={() => {
                  void d.flush();
                  router.navigate({ pathname: '/rx', params: { id: p.id, edit: edit ?? '' } });
                }}
                accessibilityRole="button"
              >
                {/* One line (DIG-60): shrinks a little on narrow phones instead of wrapping. */}
                <Text
                  style={styles.primaryText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  Next: Orders & Rx
                </Text>
              </Pressable>
            </View>
          ) : editing ? (
            <View style={styles.actions}>
              <Pressable
                style={[styles.outlineButton, { flex: 1 }]}
                onPress={() => router.navigate({ pathname: '/patient', params: { id: p.id } })}
                accessibilityRole="button"
              >
                <Text style={styles.outlineText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.primaryButton,
                  { flex: 1.3 },
                  (readOnly || savingEdit || state.unsaved === 0 || (askReason && !reason.trim())) && {
                    opacity: 0.5,
                  },
                ]}
                onPress={() => void saveEdit()}
                disabled={readOnly || savingEdit || state.unsaved === 0 || (askReason && !reason.trim())}
                accessibilityRole="button"
              >
                {savingEdit ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={styles.primaryText}>Save as version {editing.version + 1}</Text>
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.actions}>
              <Pressable
                style={[styles.outlineButton, { flex: 1 }]}
                onPress={() => void d.flush()}
                disabled={readOnly}
                accessibilityRole="button"
              >
                <Text style={styles.outlineText}>Save draft</Text>
              </Pressable>
              <Pressable
                style={[styles.primaryButton, { flex: 1.3 }, readOnly && { opacity: 0.5 }]}
                onPress={() => {
                  void d.flush();
                  setMode('review');
                  track({
                    type: 'review.opened',
                    visitId: state.visitId,
                    seconds: sinceConsultStart(state.visitId),
                  });
                }}
                disabled={readOnly}
                accessibilityRole="button"
              >
                <Text style={styles.primaryText}>Next: Review</Text>
              </Pressable>
            </View>
          )}
        </>
      )}
    </KeyboardAvoidingView>
  );
}

function ModeButton({
  label,
  selected,
  disabled,
  onPress,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      style={[styles.mode, selected && styles.modeSelected, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled || !onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
    >
      <Text style={[styles.modeText, selected && { color: colors.onPrimary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  proposalsBanner: {
    minHeight: MIN_TAP,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.warningContainer,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  proposalsText: { ...type.bodyStrong, color: colors.onSurface },
  screen: { flex: 1, backgroundColor: colors.surfaceContainer },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  errorTitle: { ...type.title, color: colors.onSurface },
  header: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 2,
  },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TAP, height: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 26, color: colors.onPrimary },
  name: { ...type.titleLarge, color: colors.onPrimary },
  headerSub: { ...type.label, color: colors.onPrimary },
  indent: { marginLeft: MIN_TAP + spacing.sm },
  content: { padding: spacing.md, gap: 12 },
  modes: { flexDirection: 'row', gap: spacing.sm },
  mode: {
    flex: 1,
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeSelected: { backgroundColor: colors.primary },
  modeText: { ...type.labelLarge, color: colors.onPrimaryContainer },
  caption: { ...type.label, color: colors.onSurfaceVariant },
  editBanner: {
    backgroundColor: colors.secondaryContainer,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  editTitle: { ...type.title, color: colors.onSecondaryContainer },
  editBody: { ...type.body, color: colors.onSecondaryContainer },
  reasonInput: {
    ...type.body,
    minHeight: MIN_TAP,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    color: colors.onSurface,
  },
  known: { ...type.label, color: colors.onSurfaceVariant },
  vitals: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  vital: {
    width: '31%',
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  vitalLabel: { ...type.label, color: colors.onSurfaceVariant },
  vitalUnit: { ...type.caption, color: colors.onSurfaceVariant },
  vitalInput: { ...type.title, color: colors.onSurface, minHeight: 40, padding: 0 },
  vitalWarning: { ...type.caption, color: colors.warning },
  chipLabel: { ...type.label, color: colors.onSurfaceVariant },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  addRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  addInput: {
    ...type.body,
    flex: 1,
    minHeight: MIN_TAP,
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.onSurface,
  },
  followUp: { ...type.bodyStrong, color: colors.onSurface },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.outlineVariant,
  },
  outlineButton: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
  },
  outlineText: { ...type.labelLarge, color: colors.primary },
  primaryButton: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  primaryText: { ...type.labelLarge, color: colors.onPrimary },
});
