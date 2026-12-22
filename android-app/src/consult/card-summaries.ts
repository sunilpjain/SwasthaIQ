import {
  EXAM_ROWS,
  EYE_FIELD,
  eyeKey,
  FIELD,
  followUpLabel,
  GASTRO_FIELD,
  glassesTable,
  glassesWarnings,
  linesMissingEye,
  IPSS_FIELD_KEYS,
  parseStones,
  stoneWarning,
  URO_FIELD,
  URO_FIELD_KEYS,
  urologyLines,
  LESIONS_FIELD,
  lesionIncomplete,
  lesionLines,
  parseLesions,
  uroWarning,
  ipssLine,
  dlqiResult,
  pasiResult,
  SEVERITY_FIELD_KEYS,
  severityLine,
  ipssResult,
  PAIN_FIELD_KEYS,
  RECOVERY_FIELD,
  tidyRom,
  painLine,
  SPECIALTY,
  SYSTEMIC_ROWS,
  VITALS,
  type Diagnosis,
  type InvestigationOrder,
  type NoteField,
  type RxLineInput,
  type Specialty,
} from '@swasthyaiq/shared';
import type { CardInfo } from '../ui/accordion';

/**
 * One-line summaries of the consult cards for the accordion (DIG-103): what a folded card shows,
 * whether it is filled (✓) and whether it needs attention (warning dot). Pure, so it is tested.
 */

export interface NoteState {
  fields: Record<string, NoteField>;
  diagnoses: Diagnosis[];
  investigations: InvestigationOrder[];
  rxLines: RxLineInput[];
  followUp: string | null;
}

const MAX = 90;
const cut = (s: string) => (s.length > MAX ? `${s.slice(0, MAX - 1)}…` : s);

function summary(parts: (string | null | undefined)[]): string | null {
  const text = parts
    .map((p) => p?.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ');
  return text ? cut(text) : null;
}

const v = (f: Record<string, NoteField>, key: string) => f[key]?.value.trim() || null;

/** Dictated or scanned values the doctor has not confirmed yet, among these keys. */
const unconfirmed = (f: Record<string, NoteField>, keys: string[]) =>
  keys.some((k) => f[k] && f[k]!.source !== 'typed' && !f[k]!.confirmed && f[k]!.value.trim());

/** DIG-124: "ROM 0–80° · Partial weight-bearing · 2 reached" from this visit's note. */
function recoveryCard(f: Record<string, NoteField>): CardInfo {
  const keys = Object.keys(f).filter((k) => k.startsWith('recovery.'));
  const reached = keys.filter((k) => k.startsWith('recovery.ms_') && v(f, k)).length;
  const rom = v(f, RECOVERY_FIELD.rom);
  const wb = v(f, RECOVERY_FIELD.weightBearing);
  return card(
    'recovery',
    [
      rom ? `ROM ${tidyRom(rom)}°` : null,
      wb ? `${wb} weight-bearing` : null,
      reached ? `${reached} reached` : null,
    ],
    keys,
    f,
  );
}

function card(
  id: string,
  parts: (string | null | undefined)[],
  keys: string[],
  f: Record<string, NoteField>,
): CardInfo {
  return { id, summary: summary(parts), attention: unconfirmed(f, keys) };
}

const eyeKeys = (key: string) => [eyeKey('OD', key), eyeKey('OS', key)];
const pair = (f: Record<string, NoteField>, key: string, label: string) => {
  const od = v(f, eyeKey('OD', key));
  const os = v(f, eyeKey('OS', key));
  return od || os ? `${label} OD ${od ?? '—'} · OS ${os ?? '—'}` : null;
};

/** Consult tab cards, in screen order. */
export function historyCards(specialty: Specialty, n: NoteState): CardInfo[] {
  const f = n.fields;
  const vitalKeys = VITALS.map((x) => x.key);
  const vitals = card(
    'vitals',
    VITALS.map((x) => (v(f, x.key) ? `${x.label} ${v(f, x.key)}` : null)),
    vitalKeys,
    f,
  );
  const complaint = card('complaint', [v(f, FIELD.complaint)?.split('\n').join(' · ')], [FIELD.complaint], f);
  const historyKeys = [FIELD.pastMedical, FIELD.procedures, FIELD.allergies, FIELD.familySocial];
  const history = card(
    'history',
    historyKeys.map((k) => v(f, k)),
    historyKeys,
    f,
  );
  const layout = SPECIALTY[specialty].layout;
  // DIG-135: local examination, and one line per system.
  const systems = SYSTEMIC_ROWS.map((r) => (v(f, r.key) ? `${r.label}: ${v(f, r.key)}` : null));
  const systemKeys = SYSTEMIC_ROWS.map((r) => r.key);
  const local = card('local', [v(f, FIELD.localExam)], [FIELD.localExam], f);
  const systemic = card(
    'systemic',
    [v(f, FIELD.systemicExam), ...systems],
    [FIELD.systemicExam, ...systemKeys],
    f,
  );
  if (layout === 'eye') {
    const examKeys = EXAM_ROWS.flatMap((r) => eyeKeys(r.key));
    const examFilled = EXAM_ROWS.filter((r) => v(f, eyeKey('OD', r.key)) || v(f, eyeKey('OS', r.key))).length;
    return [
      card('purpose', [v(f, EYE_FIELD.purpose)], [EYE_FIELD.purpose], f),
      complaint,
      history,
      card(
        'vision',
        [pair(f, 'va_unaided', 'VA'), pair(f, 'bcva', 'BCVA'), pair(f, 'refraction', 'Ref')],
        [...eyeKeys('va_unaided'), ...eyeKeys('bcva'), ...eyeKeys('refraction')],
        f,
      ),
      card('iop', [pair(f, 'iop', 'IOP'), v(f, EYE_FIELD.iopMethod)], eyeKeys('iop'), f),
      card(
        'exam',
        [examFilled ? `${examFilled} of ${EXAM_ROWS.length} rows filled` : null, v(f, EYE_FIELD.examNotes)],
        examKeys,
        f,
      ),
      card(
        'dilatation',
        [v(f, EYE_FIELD.dilatation), v(f, EYE_FIELD.dilatationDrug)],
        [EYE_FIELD.dilatation],
        f,
      ),
      // DIG-135: often left empty in an eye consult, so an empty one is never the card opened first.
      ...[local, systemic].map((c) => (c.summary === null ? { ...c, filled: false as const } : c)),
      // DIG-94: photos live on the visit, not in the note, so the folded card shows no summary.
      { id: 'photos', summary: null, attention: false, filled: false },
      vitals,
    ];
  }
  const general = card('general', [v(f, FIELD.generalExam)], [FIELD.generalExam], f);
  if (layout === 'general') {
    // DIG-115: general exam and one systemic examination box; DIG-123: pain after the vitals.
    const pain = SPECIALTY[specialty].painScore ? [card('pain', [painLine(f)], PAIN_FIELD_KEYS, f)] : [];
    const recovery = SPECIALTY[specialty].recovery ? [recoveryCard(f)] : [];
    // DIG-131: amber when a value is outside the usual range (warns only).
    const uroWarn = URO_FIELD_KEYS.some((k) => uroWarning(k, v(f, k) ?? ''));
    const uroStones = parseStones(v(f, URO_FIELD.stones) ?? '').some((s) => stoneWarning(s));
    const uro = SPECIALTY[specialty].urologyFindings
      ? [
          {
            ...card(
              'uro',
              urologyLines(f).map((l) => l.text),
              URO_FIELD_KEYS,
              f,
            ),
            ...(uroWarn || uroStones ? { attention: true } : {}),
          },
        ]
      : [];
    // DIG-133: one line per lesion; amber while a lesion lacks its morphology or site.
    const lesionList = parseLesions(v(f, LESIONS_FIELD) ?? '');
    const lesions = SPECIALTY[specialty].lesions
      ? [
          {
            ...card(
              'lesions',
              lesionLines(f).map((l) => l.text),
              [LESIONS_FIELD],
              f,
            ),
            ...(lesionList.some(lesionIncomplete) ? { attention: true } : {}),
          },
        ]
      : [];
    // DIG-130: amber while the IPSS is partly filled.
    const ipssPartial = ipssResult(f)?.total === null;
    const ipss = SPECIALTY[specialty].ipss
      ? [{ ...card('ipss', [ipssLine(f)], IPSS_FIELD_KEYS, f), ...(ipssPartial ? { attention: true } : {}) }]
      : [];
    // DIG-134: amber while PASI or DLQI is partly filled.
    const sevPartial = pasiResult(f)?.total === null || dlqiResult(f)?.total === null;
    const severity = SPECIALTY[specialty].skinSeverity
      ? [
          {
            ...card('severity', [severityLine(f)], SEVERITY_FIELD_KEYS, f),
            ...(sevPartial ? { attention: true } : {}),
          },
        ]
      : [];
    return [
      complaint,
      history,
      vitals,
      ...pain,
      ...ipss,
      ...recovery,
      general,
      local,
      systemic,
      ...uro,
      ...lesions,
      ...severity,
      { id: 'photos', summary: null, attention: false, filled: false },
    ];
  }
  const paKeys = [GASTRO_FIELD.perAbdomen, GASTRO_FIELD.otherSystems, GASTRO_FIELD.alarmFeatures];
  return [
    complaint,
    history,
    vitals,
    general,
    local,
    // P/A first: it is what the gastro doctor looks for on the folded card.
    card('pa', [...paKeys.map((k) => v(f, k)), ...systems], [...paKeys, ...systemKeys], f),
  ];
}

/** Orders & Rx tab cards, in screen order. */
export function orderCards(specialty: Specialty, n: NoteState, now: Date): CardInfo[] {
  const f = n.fields;
  const diagnosis: CardInfo = {
    id: 'diagnosis',
    summary: summary([
      n.diagnoses.map((d) => (d.icd10Code ? `${d.icd10Code} ${d.label}` : d.label)).join(', '),
      v(f, FIELD.assessment),
    ]),
    // A diagnosis is needed to sign.
    attention: n.diagnoses.length === 0 || unconfirmed(f, [FIELD.assessment]),
  };
  const noEye = linesMissingEye(n.rxLines).length;
  const medication: CardInfo = {
    id: 'medication',
    summary: n.rxLines.length
      ? summary([
          `${n.rxLines.length} medicine${n.rxLines.length === 1 ? '' : 's'}`,
          n.rxLines.map((l) => l.medicineGeneric).join(', '),
        ])
      : null,
    attention: noEye > 0,
  };
  const planKeys = [GASTRO_FIELD.planType, FIELD.plan, FIELD.advice];
  const plan = card(
    'plan',
    [
      n.investigations.length ? `Tests: ${n.investigations.map((t) => t.testName).join(', ')}` : null,
      ...planKeys.map((k) => v(f, k)),
      n.followUp ? followUpLabel(n.followUp, now) : null,
    ],
    planKeys,
    f,
  );
  if (SPECIALTY[specialty].layout === 'eye') {
    const surgery = card(
      'surgery',
      [v(f, EYE_FIELD.surgeryEye), v(f, EYE_FIELD.surgeryIol)],
      [EYE_FIELD.surgeryEye],
      f,
    );
    const g = glassesTable(f);
    const glasses: CardInfo = {
      id: 'glasses',
      summary: g
        ? summary([...g.rows.map((r) => `${r[0]} ${r[1]} / ${r[2]} × ${r[3]}`), ...g.details.slice(0, 1)])
        : null,
      attention: glassesWarnings(f).length > 0,
    };
    return [diagnosis, surgery, medication, glasses, plan];
  }
  return [diagnosis, medication, plan];
}

/** Opens at the first empty card (DIG-103); with everything filled, at the first needing attention. */
export function firstToOpen(cards: CardInfo[]): string[] {
  const first = cards.find((c) => c.summary === null && c.filled !== false) ?? cards.find((c) => c.attention);
  return first ? [first.id] : [];
}
