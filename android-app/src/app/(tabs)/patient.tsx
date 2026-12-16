import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ageSex,
  followUpDate,
  ipssChangeLine,
  severitySummaryLine,
  parseStones,
  stonePhrase,
  painChangeLine,
  recoveryLine,
  specialtyInfo,
  type PatientDetail,
} from '@swasthyaiq/shared';
import { growthCard, growthLineText } from '../../patient/growth-view';
import { immunisationCard } from '../../patient/immunisation-view';
import { developmentCard } from '../../patient/development-view';
import { ApiError } from '../../api/client';
import { api, useSession } from '../../auth/SessionProvider';
import Placeholder from '../../components/Placeholder';
import PhotoCompareCard from '../../photos/PhotoCompareCard';
import ProfileMenu from '../../components/ProfileMenu';
import { canEdit, versionTag } from '../../consult/amend';
import Card, { cardStyles } from '../../patient/Card';
import PregnancyBadge from '../../patient/PregnancyBadge';
import { patientCards, pregnancySummary } from '../../patient/patient-cards';
import { filterTimeline, timelineDoctors, visitTag } from '../../patient/visit-record';
import Chip, { Chips } from '../../consult/Chip';
import { Accordion, AccordionBar } from '../../ui/accordion';
import ReportsCard from '../../reports/ReportsCard';
import ConditionsCard from '../../patient/ConditionsCard';
import {
  currentMedicineRows,
  labFlag,
  labText,
  lastVisitLines,
  maskPhone,
  pendingText,
  sharedLabel,
  shortDate,
  visitStatusLine,
} from '../../patient/summary-view';
import { openConsult } from '../../queue/open-consult';
import { queueStore } from '../../queue/queue-instance';
import { istTime } from '../../queue/queue-view';
import { colors, MIN_TAP, radius, spacing, type } from '../../theme/tokens';

type Load =
  { status: 'loading' } | { status: 'error'; offline: boolean } | { status: 'ready'; data: PatientDetail };

/** Patient summary (DIG-48, hi-fi screen 3): everything the doctor needs before the consult. */
export default function PatientScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { me } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  // DIG-49: timeline filter by doctor (null = all).
  const [timelineDoctor, setTimelineDoctor] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [, setQueueTick] = useState(0);

  // The header's appointment and check-in times come from the queue.
  useEffect(() => queueStore.subscribe(() => setQueueTick((n) => n + 1)), []);

  const fetchPatient = useCallback(async () => {
    if (!id) return;
    try {
      setLoad({ status: 'ready', data: await api.patient(id) });
    } catch (e) {
      setLoad({ status: 'error', offline: e instanceof ApiError && e.code === 'network' });
    }
  }, [id]);

  useEffect(() => {
    setLoad({ status: 'loading' });
    void fetchPatient();
  }, [fetchPatient]);

  // DIG-125: back from the pregnancy form, show what was saved (quietly; the first focus is the load above).
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) void fetchPatient();
      focused.current = true;
    }, [fetchPatient]),
  );

  if (!id) {
    return (
      <Placeholder title="Patient" sprint="the Queue tab">
        <Text style={cardStyles.empty}>Pick a patient in the Queue tab to see their summary.</Text>
      </Placeholder>
    );
  }
  if (load.status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
        <Text style={cardStyles.empty}>Loading the patient summary…</Text>
      </View>
    );
  }
  if (load.status === 'error') {
    return (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>{load.offline ? 'No connection' : 'Could not load the patient'}</Text>
        <Text style={cardStyles.empty}>Nothing was changed.</Text>
        <Pressable
          style={styles.outlineButton}
          onPress={() => void fetchPatient()}
          accessibilityRole="button"
        >
          <Text style={styles.outlineText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  const d = load.data;
  const p = d.patient;
  const myId = me?.id ?? null;
  const entry = queueStore.state.entries.find((e) => e.patient.id === p.id);
  const status = entry
    ? visitStatusLine(istTime(entry.appointmentAt), entry.checkedInAt ? istTime(entry.checkedInAt) : null)
    : null;
  const withMe = entry?.status === 'in_consult' && entry.inConsultWithUserId === myId;
  // DIG-96: the other doctor's patients are view-only.
  const mine = p.primaryDoctorId === myId;
  const shared = sharedLabel(d.visits, myId);
  const meds = currentMedicineRows(d.currentMedicines, myId);
  const last = lastVisitLines(d, myId);
  const now = new Date();
  // DIG-103: what each folded card shows.
  const info = me ? specialtyInfo(me.specialty) : null;
  const showPain = !!info?.painScore;
  const showRecovery = !!info?.recovery;
  // DIG-119: paediatrics only.
  const showGrowth = !!info?.growth;
  const growth = showGrowth ? growthCard(d.growth, p) : null;
  // DIG-120: paediatrics only.
  const showImmunisation = !!info?.immunisation;
  // DIG-121: paediatrics only.
  const showDevelopment = !!info?.development;
  // DIG-130: urology only.
  const showIpss = !!info?.ipss;
  // DIG-134: dermatology only.
  const showSeverity = !!info?.skinSeverity;
  // DIG-131: urology only.
  const showUrology = !!info?.urologyFindings;
  // DIG-132: dermatology compares clinical photos by body site.
  const showPhotoCompare = !!info?.photoCompare;
  // DIG-125: the full card for gynaecology, female patients only; the banner is for everyone.
  const showPregnancy = !!info?.pregnancyCard && p.sex === 'F';
  const today = followUpDate(0, now);
  const cards = patientCards(
    d,
    meds.length,
    last ? `${last.meta} · ${last.diagnosis}` : null,
    {
      pain: showPain,
      recovery: showRecovery,
      pregnancy: showPregnancy,
      growth: showGrowth,
      immunisation: showImmunisation,
      development: showDevelopment,
      ipss: showIpss,
      skinSeverity: showSeverity,
      urology: showUrology,
    },
    today,
  );
  const ongoing = d.pregnancy?.state === 'pregnant' ? d.pregnancy.pregnancy : null;
  const feeding = d.pregnancy?.state === 'breastfeeding' ? d.pregnancy.pregnancy : null;
  const stopFeeding = () =>
    Alert.alert('End breastfeeding?', 'The patient will no longer show as breastfeeding.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End',
        onPress: async () => {
          try {
            await api.stopBreastfeeding(p.id, feeding!.id);
            await fetchPatient();
          } catch {
            Alert.alert('Not changed', 'Try again when you are online.');
          }
        },
      },
    ]);
  const lastTag = d.lastVisit ? versionTag(d.lastVisit, now, istTime) : null;
  // DIG-97: the signing doctor can edit a signed visit; it is saved as a new version.
  const editVisit = (visitId: string) => {
    setTimelineOpen(false);
    router.navigate({ pathname: '/consult', params: { id: p.id, edit: visitId } });
  };
  // DIG-86: the doctor's name only when the patient is the other doctor's (opened from "All").
  const otherDoctor = me && p.primaryDoctorId !== me.id ? entry?.doctorName : null;
  const subtitle = [maskPhone(p.phone), otherDoctor ? `${otherDoctor}'s patient` : null]
    .filter(Boolean)
    .join(' · ');

  async function startConsult() {
    setStarting(true);
    try {
      if (withMe || (await openConsult(p.id)))
        router.navigate({ pathname: '/consult', params: { id: p.id, edit: '' } });
    } finally {
      setStarting(false);
    }
  }

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Pressable
            onPress={() => router.navigate('/')}
            style={styles.back}
            accessibilityRole="button"
            accessibilityLabel="Back to the queue"
          >
            <Text style={styles.backText}>←</Text>
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} accessibilityRole="header">
              {p.fullName} · {ageSex(p)}
            </Text>
            {subtitle ? <Text style={styles.headerSub}>{subtitle}</Text> : null}
          </View>
          <ProfileMenu variant="kebab" />
        </View>
        {p.allergies.length > 0 ? (
          <View style={styles.allergy} accessibilityRole="alert">
            <Text style={styles.allergyText}>Allergy: {p.allergies.join(', ')}</Text>
          </View>
        ) : (
          <Text style={styles.headerSub}>No known allergies</Text>
        )}
        <PregnancyBadge status={d.pregnancy} indent={MIN_TAP + spacing.sm} />
        {status ? <Text style={styles.headerStatus}>{status}</Text> : null}
      </View>

      <Accordion screen="patient" cards={cards} initialOpen={['medicines', 'last-visit']}>
        <ScrollView
          style={styles.body}
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              colors={[colors.primary]}
              onRefresh={async () => {
                setRefreshing(true);
                await fetchPatient();
                setRefreshing(false);
              }}
            />
          }
        >
          <AccordionBar />
          {shared ? (
            <View style={styles.shared}>
              <Text style={styles.sharedText}>{shared}</Text>
            </View>
          ) : null}

          <ConditionsCard patientId={p.id} conditions={d.conditions} onChanged={() => void fetchPatient()} />

          <Card id="medicines" title="Current medicines">
            {meds.length === 0 ? <Text style={cardStyles.empty}>No current medicines.</Text> : null}
            {meds.map((m) => (
              <View key={m.key} style={cardStyles.line}>
                <Text style={cardStyles.lineText}>{m.text}</Text>
                <Text style={cardStyles.lineSide}>{m.by}</Text>
              </View>
            ))}
          </Card>

          <Card
            id="last-visit"
            title="Last visit"
            action={d.visits.length ? 'Timeline' : undefined}
            onAction={() => setTimelineOpen(true)}
          >
            {last ? (
              <>
                <Text style={styles.meta}>
                  {last.meta}
                  {lastTag ? ` · ${lastTag}` : ''}
                </Text>
                <Text style={styles.diagnosis}>{last.diagnosis}</Text>
                {last.rx ? <Text style={cardStyles.lineText}>{last.rx}</Text> : null}
                {d.lastVisit ? (
                  <Pressable
                    style={styles.editLink}
                    onPress={() =>
                      router.push({ pathname: '/summary', params: { visitId: d.lastVisit!.id } })
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Open the last visit's prescription"
                  >
                    <Text style={styles.outlineText}>Prescription</Text>
                  </Pressable>
                ) : null}
                {d.lastVisit && canEdit(d.lastVisit, myId) ? (
                  <Pressable
                    style={styles.editLink}
                    onPress={() => editVisit(d.lastVisit!.id)}
                    accessibilityRole="button"
                    accessibilityLabel="Edit the last visit's note"
                  >
                    <Text style={styles.outlineText}>Edit note</Text>
                  </Pressable>
                ) : null}
              </>
            ) : (
              <Text style={cardStyles.empty}>No previous visits. This is the patient’s first visit.</Text>
            )}
          </Card>

          {showPregnancy ? (
            <Card id="pregnancy" title="Pregnancy">
              {d.pregnancy ? (
                <Text style={cardStyles.lineText}>{pregnancySummary(d, today)}</Text>
              ) : (
                <Text style={cardStyles.empty}>No pregnancy recorded.</Text>
              )}
              <View style={styles.pregnancyActions}>
                {ongoing ? (
                  <>
                    <Pressable
                      style={styles.editLink}
                      onPress={() =>
                        router.push({ pathname: '/pregnancy', params: { patientId: p.id, mode: 'edit' } })
                      }
                      accessibilityRole="button"
                    >
                      <Text style={styles.outlineText}>Edit</Text>
                    </Pressable>
                    <Pressable
                      style={styles.editLink}
                      onPress={() =>
                        router.push({ pathname: '/pregnancy', params: { patientId: p.id, mode: 'end' } })
                      }
                      accessibilityRole="button"
                    >
                      <Text style={styles.outlineText}>End pregnancy</Text>
                    </Pressable>
                  </>
                ) : (
                  <Pressable
                    style={styles.editLink}
                    onPress={() =>
                      router.push({ pathname: '/pregnancy', params: { patientId: p.id, mode: 'record' } })
                    }
                    accessibilityRole="button"
                  >
                    <Text style={styles.outlineText}>Record pregnancy</Text>
                  </Pressable>
                )}
                {feeding ? (
                  <Pressable style={styles.editLink} onPress={stopFeeding} accessibilityRole="button">
                    <Text style={styles.outlineText}>End breastfeeding</Text>
                  </Pressable>
                ) : null}
              </View>
            </Card>
          ) : null}

          {showRecovery ? (
            <Card id="recovery" title="Recovery">
              {d.recovery ? (
                <>
                  <Text style={cardStyles.lineText}>{recoveryLine(d.recovery)}</Text>
                  {d.recovery.milestones
                    .filter((m) => m.state === 'behind')
                    .map((m) => (
                      <Text key={m.id} style={[cardStyles.lineText, { color: colors.warning }]}>
                        Behind: {m.label} (week {m.week})
                      </Text>
                    ))}
                </>
              ) : (
                <Text style={cardStyles.empty}>No recovery plan. Start one in the consult.</Text>
              )}
            </Card>
          ) : null}

          {showDevelopment ? (
            <Card id="development" title="Development">
              {(() => {
                const card = developmentCard(p, d.development, today);
                if (!p.dateOfBirth) {
                  return <Text style={cardStyles.empty}>Add the date of birth to see the milestones.</Text>;
                }
                if (!card.line) {
                  return (
                    <Text style={cardStyles.empty}>
                      No milestones recorded yet. Mark them in the consult.
                    </Text>
                  );
                }
                return (
                  <>
                    <Text style={[cardStyles.lineText, card.attention && { color: colors.warning }]}>
                      {card.line}
                    </Text>
                    {card.delayed.map((r) => (
                      <Text key={r.milestone.id} style={[cardStyles.lineText, { color: colors.warning }]}>
                        Not yet: {r.milestone.label} (by {r.milestone.by} m)
                      </Text>
                    ))}
                  </>
                );
              })()}
            </Card>
          ) : null}

          {showImmunisation ? (
            <Card
              id="immunisation"
              title="Immunisation"
              action={p.dateOfBirth ? 'Open' : undefined}
              onAction={() => router.push({ pathname: '/immunisation', params: { patientId: p.id } })}
            >
              {(() => {
                const card = immunisationCard(p, d.immunisations, today);
                if (!card.line) {
                  return <Text style={cardStyles.empty}>Add the date of birth to see the IAP schedule.</Text>;
                }
                return (
                  <>
                    <Text style={cardStyles.lineText}>{card.line}</Text>
                    {card.overdue.map((r) => (
                      <Text key={r.dose.id} style={[cardStyles.lineText, { color: colors.warning }]}>
                        Overdue: {r.dose.label}
                      </Text>
                    ))}
                  </>
                );
              })()}
            </Card>
          ) : null}

          {growth ? (
            <Card
              id="growth"
              title="Growth"
              action={growth.lines.length ? 'Chart' : undefined}
              onAction={() => router.push({ pathname: '/growth', params: { patientId: p.id } })}
            >
              {growth.lines.length === 0 ? (
                <Text style={cardStyles.empty}>No growth readings yet. Record them in the consult.</Text>
              ) : (
                <Text style={styles.labDate}>{shortDate(growth.date!)}</Text>
              )}
              {growth.lines.map((l) => (
                <Text
                  key={l.measure}
                  style={[cardStyles.lineText, l.warn ? { color: colors.warning } : null]}
                >
                  {growthLineText(l)}
                  {l.warn ? ` · ${l.warn}` : ''}
                </Text>
              ))}
              {growth.falls.map((f) => (
                <Text key={f} style={[cardStyles.lineText, { color: colors.warning }]}>
                  {f}
                </Text>
              ))}
            </Card>
          ) : null}

          {showPain ? (
            <Card
              id="pain"
              title="Pain"
              action={d.pain ? 'Trend' : undefined}
              onAction={() => router.push({ pathname: '/trend', params: { patientId: p.id, code: 'PAIN' } })}
            >
              {d.pain ? (
                <Text style={cardStyles.lineText}>
                  {painChangeLine(d.pain.score, d.pain.previous)}
                  <Text style={styles.labDate}> {shortDate(d.pain.visitDate)}</Text>
                </Text>
              ) : (
                <Text style={cardStyles.empty}>No pain score recorded yet.</Text>
              )}
            </Card>
          ) : null}

          {showPhotoCompare ? <PhotoCompareCard patientId={p.id} /> : null}

          {showUrology ? (
            <Card
              id="urology"
              title="Urology"
              action={d.urology?.psa || d.urology?.qmax || d.urology?.pvr ? 'Trends' : undefined}
              onAction={() =>
                router.push({
                  pathname: '/trend',
                  params: {
                    patientId: p.id,
                    code: d.urology?.psa ? 'PSA' : d.urology?.qmax ? 'QMAX' : 'PVR',
                  },
                })
              }
            >
              {d.urology ? (
                <>
                  {d.urology.psa ? (
                    <Text style={cardStyles.lineText}>
                      PSA {d.urology.psa.value} ng/mL
                      {d.urology.psa.previous === null ? '' : ` (was ${d.urology.psa.previous})`}
                      <Text style={styles.labDate}> {shortDate(d.urology.psa.date)}</Text>
                    </Text>
                  ) : null}
                  {d.urology.qmax || d.urology.pvr ? (
                    <Text style={cardStyles.lineText}>
                      {[
                        d.urology.qmax ? `Qmax ${d.urology.qmax.value} ml/s` : null,
                        d.urology.pvr ? `PVR ${d.urology.pvr.value} ml` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      <Text style={styles.labDate}>
                        {' '}
                        {shortDate((d.urology.qmax ?? d.urology.pvr)!.date)}
                      </Text>
                    </Text>
                  ) : null}
                  {d.urology.stones?.lines.map((l) => (
                    <Text key={l} style={cardStyles.lineText}>
                      {stonePhrase(parseStones(l)[0]!)}
                      <Text style={styles.labDate}> {shortDate(d.urology!.stones!.date)}</Text>
                    </Text>
                  ))}
                </>
              ) : (
                <Text style={cardStyles.empty}>No PSA, uroflowmetry or stones recorded yet.</Text>
              )}
            </Card>
          ) : null}

          {showSeverity ? (
            <Card
              id="severity"
              title="Severity"
              action={d.skinSeverity ? 'Trend' : undefined}
              onAction={() =>
                router.push({
                  pathname: '/trend',
                  params: { patientId: p.id, code: d.skinSeverity?.pasi ? 'PASI' : 'DLQI' },
                })
              }
            >
              {d.skinSeverity ? (
                <Text style={cardStyles.lineText}>{severitySummaryLine(d.skinSeverity)}</Text>
              ) : (
                <Text style={cardStyles.empty}>No PASI or DLQI recorded yet.</Text>
              )}
            </Card>
          ) : null}

          {showIpss ? (
            <Card
              id="ipss"
              title="IPSS"
              action={d.ipss ? 'Trend' : undefined}
              onAction={() => router.push({ pathname: '/trend', params: { patientId: p.id, code: 'IPSS' } })}
            >
              {d.ipss ? (
                <Text style={cardStyles.lineText}>
                  {ipssChangeLine(d.ipss.total, d.ipss.qol, d.ipss.previous)}
                  <Text style={styles.labDate}> {shortDate(d.ipss.visitDate)}</Text>
                </Text>
              ) : (
                <Text style={cardStyles.empty}>No IPSS recorded yet.</Text>
              )}
            </Card>
          ) : null}

          <Card
            id="labs"
            title="Latest labs"
            action={d.latestLabs.length ? 'Trends' : undefined}
            onAction={() => router.push({ pathname: '/trend', params: { patientId: p.id } })}
          >
            {d.latestLabs.length === 0 ? <Text style={cardStyles.empty}>No lab results yet.</Text> : null}
            {d.latestLabs.map((l) => {
              const flag = labFlag(l);
              return (
                <Pressable
                  key={l.testCode}
                  style={cardStyles.line}
                  onPress={() =>
                    router.push({ pathname: '/trend', params: { patientId: p.id, code: l.testCode } })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`${labText(l)}, ${flag.label}. Open the trend`}
                >
                  <Text style={cardStyles.lineText}>
                    {labText(l)}
                    <Text style={styles.labDate}> {shortDate(l.reportDate)} ›</Text>
                  </Text>
                  <Text style={[styles.flag, flag.tone !== 'normal' && { color: colors.error }]}>
                    {flag.label}
                  </Text>
                </Pressable>
              );
            })}
            {d.pendingTests.map((t) => (
              <View key={`${t.visitId}-${t.testName}`} style={styles.pending}>
                <Text style={styles.pendingText}>Pending: {pendingText(t)}</Text>
              </View>
            ))}
          </Card>

          {/* DIG-65: lab and other reports; only the patient's own doctor adds them. */}
          <ReportsCard patientId={p.id} visitId={null} canAdd={mine} />
        </ScrollView>
      </Accordion>

      <View style={styles.actions}>
        <Pressable
          style={[styles.outlineButton, { flex: 1 }]}
          onPress={() => setTimelineOpen(true)}
          disabled={d.visits.length === 0}
          accessibilityRole="button"
        >
          <Text style={[styles.outlineText, d.visits.length === 0 && { color: colors.onSurfaceVariant }]}>
            Timeline
          </Text>
        </Pressable>
        {mine ? (
          <Pressable
            style={[styles.primaryButton, { flex: 1.3 }, starting && { opacity: 0.6 }]}
            onPress={() => void startConsult()}
            disabled={starting}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>{withMe ? 'Continue consult' : 'Start consult'}</Text>
          </Pressable>
        ) : (
          <View style={[styles.viewOnly, { flex: 1.3 }]} accessibilityRole="text">
            <Text style={styles.viewOnlyText}>
              Booked with {entry?.doctorName ?? 'the other doctor'} · view only
            </Text>
          </View>
        )}
      </View>

      <Modal visible={timelineOpen} animationType="slide" onRequestClose={() => setTimelineOpen(false)}>
        <View style={styles.screen}>
          <View style={[styles.header, styles.headerTop]}>
            <Pressable
              onPress={() => setTimelineOpen(false)}
              style={styles.back}
              accessibilityRole="button"
              accessibilityLabel="Close the timeline"
            >
              <Text style={styles.backText}>←</Text>
            </Pressable>
            <Text style={styles.name}>Visits · {p.fullName}</Text>
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            {timelineDoctors(d.visits, myId).length > 1 ? (
              <Chips>
                <Chip
                  label="All"
                  selected={timelineDoctor === null}
                  onPress={() => setTimelineDoctor(null)}
                />
                {timelineDoctors(d.visits, myId).map((doc) => (
                  <Chip
                    key={doc.id}
                    label={doc.label}
                    selected={timelineDoctor === doc.id}
                    onPress={() => setTimelineDoctor(doc.id)}
                  />
                ))}
              </Chips>
            ) : null}
            {filterTimeline(d.visits, timelineDoctor).map((v) => (
              <View key={v.id} style={[styles.visit, v.doctorId !== myId && styles.visitOther]}>
                <Pressable
                  onPress={() => {
                    setTimelineOpen(false);
                    router.push({ pathname: '/visit', params: { visitId: v.id } });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Open the visit of ${shortDate(v.visitDate, true)}`}
                >
                  <Text style={styles.meta}>
                    {shortDate(v.visitDate, true)} · {visitTag(v, myId)}
                    {v.status === 'draft' ? ' · Draft' : ''}
                    {versionTag(v, now, istTime) ? ` · ${versionTag(v, now, istTime)}` : ''}
                  </Text>
                  <Text style={styles.diagnosis}>{v.diagnosis ?? 'No diagnosis recorded'}</Text>
                  <Text style={styles.outlineText}>Open visit record ›</Text>
                </Pressable>
                {v.status === 'signed' ? (
                  <Pressable
                    style={styles.editLink}
                    onPress={() => {
                      setTimelineOpen(false);
                      router.push({ pathname: '/summary', params: { visitId: v.id } });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Open the prescription of ${shortDate(v.visitDate, true)}`}
                  >
                    <Text style={styles.outlineText}>Prescription</Text>
                  </Pressable>
                ) : null}
                {canEdit(v, myId) ? (
                  <Pressable
                    style={styles.editLink}
                    onPress={() => editVisit(v.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit the note of ${shortDate(v.visitDate, true)}`}
                  >
                    <Text style={styles.outlineText}>Edit note</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  pregnancyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  visitOther: { borderLeftWidth: 4, borderLeftColor: colors.secondary, paddingLeft: spacing.sm },
  editLink: { alignSelf: 'flex-start', minHeight: MIN_TAP, justifyContent: 'center' },
  screen: { flex: 1, backgroundColor: colors.surfaceContainer },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  errorTitle: { ...type.title, color: colors.onSurface },
  header: { backgroundColor: colors.primary, padding: spacing.md, gap: spacing.sm },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  back: { width: MIN_TAP, height: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 26, color: colors.onPrimary },
  name: { ...type.titleLarge, color: colors.onPrimary },
  headerSub: { ...type.label, color: colors.onPrimary },
  headerStatus: { ...type.bodyStrong, color: colors.onPrimary, marginLeft: MIN_TAP + spacing.sm },
  allergy: {
    alignSelf: 'flex-start',
    marginLeft: MIN_TAP + spacing.sm,
    backgroundColor: colors.errorContainer,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  allergyText: { ...type.bodyStrong, color: colors.onErrorContainer },
  body: { flex: 1 },
  content: { padding: spacing.md, gap: spacing.md },
  shared: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderColor: colors.outline,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
  },
  sharedText: { ...type.body, color: colors.onSurface },
  meta: { ...type.label, color: colors.onSurfaceVariant },
  diagnosis: { ...type.bodyStrong, color: colors.onSurface },
  labDate: { ...type.label, color: colors.onSurfaceVariant },
  flag: { ...type.label, color: colors.onSurfaceVariant, paddingTop: 2 },
  pending: { backgroundColor: colors.warningContainer, borderRadius: radius.md, padding: spacing.md },
  pendingText: { ...type.body, color: colors.onWarningContainer },
  visit: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    padding: spacing.md,
    gap: spacing.xs,
  },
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
  viewOnly: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceContainerHigh,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  viewOnlyText: { ...type.label, color: colors.onSurfaceVariant, textAlign: 'center' },
});
