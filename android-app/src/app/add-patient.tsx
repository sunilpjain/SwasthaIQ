import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ADDED_PATIENT_LIMITS,
  ADDED_PATIENT_SEXES,
  dobFromTyped,
  newPatientProblems,
  normalisePhone,
  SEX_LABEL,
  type AddedPatient,
  type AppointmentInput,
  type Sex,
} from '@swasthyaiq/shared';
import { ApiError } from '../api/client';
import { api } from '../auth/SessionProvider';
import { addedSubtitle, timeChoices, todayLine, typedDate } from '../patients/add-patient-view';
import { queueStore } from '../queue/queue-instance';
import { istTime } from '../queue/queue-view';
import { colors, MIN_TAP, radius, spacing, type } from '../theme/tokens';

const SEARCH_DEBOUNCE_MS = 300;

/** Plain-words message for a failed call; never includes what was typed. */
function failure(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return 'No connection. Check the network and try again.';
    if (e.code === 'already_booked') return 'This patient is already in today’s queue.';
    if (e.code === 'not_your_patient') return 'This patient is booked with another doctor.';
    if (e.code === 'invalid_body') return 'Some details are not valid. Check the form and try again.';
  }
  return 'Something went wrong. Please try again.';
}

/**
 * DIG-106: add a sample patient (fictitious or altered name and age) and book them into today's
 * queue, or find a patient added earlier and book them again.
 */
export default function AddPatientScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string }>();
  const [query, setQuery] = useState(params.q ?? '');
  const [results, setResults] = useState<AddedPatient[] | null>(null);
  const [searchError, setSearchError] = useState(false);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    setSearchError(false);
    const t = setTimeout(() => {
      api
        .addedPatients(query.trim())
        .then((r) => {
          if (!live) return;
          setResults(r);
          // Nobody added yet: go straight to the form.
          if (r.length === 0 && !query.trim()) setShowForm(true);
        })
        .catch(() => live && setSearchError(true));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query, tick]);

  const booked = useCallback(async () => {
    await queueStore.refresh().catch(() => undefined);
    router.back();
  }, [router]);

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
            Add a patient for today
          </Text>
          <Text style={styles.sub}>Sample patients only: use a made-up or altered name and age.</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.section}>Patients you added</Text>
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder="Search name or phone"
          placeholderTextColor={colors.onSurfaceVariant}
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search patients you added"
        />
        {searchError ? (
          <Text style={styles.error}>Could not search. Check the connection and try again.</Text>
        ) : results === null ? (
          <ActivityIndicator color={colors.primary} />
        ) : results.length === 0 ? (
          <Text style={styles.hint}>
            {query.trim() ? 'No patient you added matches.' : 'You have not added any patients yet.'}
          </Text>
        ) : (
          results.map((a) => (
            <View key={a.patient.id} style={styles.result}>
              <View style={styles.resultRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{a.patient.fullName}</Text>
                  <Text style={styles.meta}>{addedSubtitle(a)}</Text>
                  {todayLine(a) ? <Text style={styles.today}>{todayLine(a)}</Text> : null}
                </View>
                {!a.today ? (
                  <Pressable
                    style={styles.outlineButton}
                    onPress={() => setBookingId(bookingId === a.patient.id ? null : a.patient.id)}
                    accessibilityRole="button"
                  >
                    <Text style={styles.outlineText}>
                      {bookingId === a.patient.id ? 'Cancel' : 'Book today'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              {bookingId === a.patient.id ? (
                <Booking
                  submitLabel="Book for today"
                  onSubmit={async (appt) => {
                    await api.bookToday(a.patient.id, appt);
                    await booked();
                  }}
                />
              ) : null}
            </View>
          ))
        )}

        <View style={styles.divider} />
        {showForm ? (
          <NewPatientForm
            onAdded={() => setTick((n) => n + 1)}
            onBooked={booked}
            onCancel={results && results.length > 0 ? () => setShowForm(false) : undefined}
          />
        ) : (
          <Pressable
            style={styles.primaryButton}
            onPress={() => setShowForm(true)}
            accessibilityRole="button"
          >
            <Text style={styles.primaryText}>＋ New patient</Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function NewPatientForm(p: { onAdded: () => void; onBooked: () => Promise<void>; onCancel?: () => void }) {
  const [fullName, setFullName] = useState('');
  const [sex, setSex] = useState<Sex | null>(null);
  const [age, setAge] = useState('');
  // DIG-116: a child's date of birth gives the age in months; adults can just give years.
  const [byDob, setByDob] = useState(false);
  const [dob, setDob] = useState('');
  const [phone, setPhone] = useState('');
  const [tried, setTried] = useState(false);
  const problems = newPatientProblems({ fullName, sex, age, dob: byDob ? dob : null, phone });
  const show = (k: keyof typeof problems) => (tried ? problems[k] : undefined);

  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={styles.section}>New patient</Text>
      <Field label="Name" error={show('fullName')}>
        <TextInput
          style={styles.input}
          value={fullName}
          onChangeText={setFullName}
          placeholder="Made-up or altered name"
          placeholderTextColor={colors.onSurfaceVariant}
          maxLength={ADDED_PATIENT_LIMITS.nameMax}
          autoCapitalize="words"
          accessibilityLabel="Name"
        />
      </Field>
      <Field label="Gender" error={show('sex')}>
        <View style={styles.chips}>
          {ADDED_PATIENT_SEXES.map((s) => (
            <Chip key={s} label={SEX_LABEL[s]} selected={sex === s} onPress={() => setSex(s)} />
          ))}
        </View>
      </Field>
      <View style={styles.chips}>
        <Chip label="Age in years" selected={!byDob} onPress={() => setByDob(false)} />
        <Chip label="Date of birth" selected={byDob} onPress={() => setByDob(true)} />
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <View style={{ flex: byDob ? 1.4 : 1 }}>
          {byDob ? (
            <Field label="Date of birth" error={show('dob')}>
              <TextInput
                style={styles.input}
                value={dob}
                onChangeText={(v) => setDob(typedDate(v))}
                keyboardType="number-pad"
                maxLength={10}
                placeholder="DD/MM/YYYY"
                placeholderTextColor={colors.onSurfaceVariant}
                accessibilityLabel="Date of birth, day month year"
              />
            </Field>
          ) : (
            <Field label="Age (years)" error={show('age')}>
              <TextInput
                style={styles.input}
                value={age}
                onChangeText={(v) => setAge(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                maxLength={3}
                accessibilityLabel="Age in years"
              />
            </Field>
          )}
        </View>
        <View style={{ flex: 2 }}>
          <Field label="Phone (optional)" error={show('phone')}>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              maxLength={16}
              placeholder="10-digit mobile"
              placeholderTextColor={colors.onSurfaceVariant}
              accessibilityLabel="Phone"
            />
          </Field>
        </View>
      </View>

      <Booking
        submitLabel="Add and book for today"
        onCancel={p.onCancel}
        onSubmit={async (appt) => {
          setTried(true);
          if (Object.keys(problems).length > 0 || !sex) return false;
          const added = await api.addPatient({
            fullName: fullName.trim(),
            sex,
            ...(byDob ? { dateOfBirth: dobFromTyped(dob) } : { ageYears: Number(age) }),
            phone: phone.trim() ? normalisePhone(phone) : null,
          });
          p.onAdded();
          try {
            await api.bookToday(added.patient.id, appt);
          } catch (e) {
            Alert.alert(
              'Patient added, not booked',
              `${failure(e)} Find them above under “Patients you added”.`,
            );
            return true;
          }
          await p.onBooked();
          return true;
        }}
      />
    </View>
  );
}

/** Time today, reason and "Arrived now"; shared by booking an existing and a new patient. */
function Booking(p: {
  submitLabel: string;
  /** Returns false when the form above is not valid yet (nothing was sent). */
  onSubmit: (appt: AppointmentInput) => Promise<boolean | void>;
  onCancel?: () => void;
}) {
  const [at, setAt] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [arrived, setArrived] = useState(false);
  const [busy, setBusy] = useState(false);
  const times = useMemo(() => timeChoices(new Date()), []);

  const submit = async () => {
    setBusy(true);
    try {
      await p.onSubmit({ appointmentAt: at, reason: reason.trim() || null, arrived });
    } catch (e) {
      Alert.alert('Not saved', failure(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.booking}>
      <Text style={styles.label}>Time today</Text>
      <View style={styles.chips}>
        <Chip label="Next free" selected={at === null} onPress={() => setAt(null)} />
        {times.map((t) => (
          <Chip key={t} label={istTime(t)} selected={at === t} onPress={() => setAt(t)} />
        ))}
      </View>
      <Text style={styles.label}>Reason (optional)</Text>
      <TextInput
        style={styles.input}
        value={reason}
        onChangeText={setReason}
        placeholder="e.g. Follow-up, Eye check"
        placeholderTextColor={colors.onSurfaceVariant}
        maxLength={ADDED_PATIENT_LIMITS.reasonMax}
        accessibilityLabel="Reason for the visit"
      />
      <View style={styles.chips}>
        <Chip label="Arrived now" selected={arrived} onPress={() => setArrived((v) => !v)} />
      </View>
      <View style={styles.actions}>
        {p.onCancel ? (
          <Pressable
            style={[styles.outlineButton, { flex: 1 }]}
            onPress={p.onCancel}
            accessibilityRole="button"
          >
            <Text style={styles.outlineText}>Cancel</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={[styles.primaryButton, { flex: 2 }, busy && { opacity: 0.6 }]}
          onPress={() => void submit()}
          disabled={busy}
          accessibilityRole="button"
        >
          {busy ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.primaryText}>{p.submitLabel}</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

function Field(p: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.label}>{p.label}</Text>
      {p.children}
      {p.error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {p.error}
        </Text>
      ) : null}
    </View>
  );
}

function Chip(p: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={p.onPress}
      style={[styles.chip, p.selected && styles.chipSelected]}
      accessibilityRole="button"
      accessibilityState={{ selected: p.selected }}
    >
      <Text style={[styles.chipText, p.selected && { color: colors.onPrimaryContainer }]}>
        {p.selected ? '✓ ' : ''}
        {p.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.outlineVariant,
  },
  back: { minWidth: MIN_TAP, minHeight: MIN_TAP, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 24, color: colors.primary },
  title: { ...type.title, color: colors.onSurface },
  sub: { ...type.label, color: colors.onSurfaceVariant },
  content: { padding: spacing.md, gap: spacing.sm, paddingBottom: spacing.xl },
  section: { ...type.title, color: colors.onSurface, marginTop: spacing.sm },
  label: { ...type.label, color: colors.onSurfaceVariant },
  hint: { ...type.body, color: colors.onSurfaceVariant },
  error: { ...type.label, color: colors.error },
  input: {
    ...type.body,
    minHeight: MIN_TAP,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.outline,
    paddingHorizontal: spacing.md,
    color: colors.onSurface,
    backgroundColor: colors.surface,
  },
  result: {
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: radius.sm,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { ...type.bodyStrong, color: colors.onSurface },
  meta: { ...type.label, color: colors.onSurfaceVariant },
  today: { ...type.label, color: colors.primary },
  divider: { height: 1, backgroundColor: colors.outlineVariant, marginVertical: spacing.sm },
  booking: { gap: spacing.sm, marginTop: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: MIN_TAP,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.outline,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.primaryContainer, borderColor: colors.primary },
  chipText: { ...type.labelLarge, color: colors.onSurface },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  outlineButton: {
    minHeight: MIN_TAP,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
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
