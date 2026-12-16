import {
  ALARM_FEATURES,
  FIELD,
  GASTRO_FIELD,
  ICD10_CODE_RE,
  INVESTIGATION_CHIPS,
  LIST_PROPOSAL_FIELD,
  NO_ALARM_FEATURES,
  GROWTH_FIELD_KEYS,
  growthWarning,
  IPSS_FIELD,
  parseStones,
  stonesValue,
  stoneWarning,
  URO_FIELD,
  LESIONS_FIELD,
  lesionIncomplete,
  lesionsValue,
  parseLesions,
  URO_SECTION,
  uroNumber,
  uroWarning,
  ipssQol,
  ipssTotal,
  PAIN_FIELD,
  painScore,
  OTHER_LAB_CODE,
  PROPOSAL_CONFIDENCE_REVIEW,
  SPECIALTIES,
  SPECIALTY,
  followUpDate,
  followUpLabel,
  iopWarning,
  labTestByCode,
  lineFromMedicine,
  lineFromText,
  lineSig,
  lineTitle,
  matchLabTestName,
  vitalWarning,
  type Diagnosis,
  type Eye,
  type FieldKey,
  type InvestigationOrder,
  type Medicine,
  type ProposalBatchInput,
  type ProposedRxLine,
  type Specialty,
} from '@swasthyaiq/shared';
import { routeOf } from '../medicines/catalogue';
import { fieldSpecs, type StructuredNote } from './structure-prompt';

/**
 * DIG-59: turns the model's answer into proposals for the doctor. Everything here is
 * deterministic and tested: which keys are allowed, option values, vitals that look wrong, drug
 * and test names matched against the clinic's lists, and names that had to be corrected from what
 * was heard (flagged amber, so the doctor checks them).
 */

/** Amber in the review screen (PROPOSAL_CONFIDENCE_REVIEW is 0.85). */
const FLAG = 0.8;
/** A drug or test that is not on the clinic's lists. */
const NOT_LISTED = 0.7;
/** A vital that fails the range check. */
const DOUBTFUL_NUMBER = 0.6;
const MAX_ITEMS = 100;

type Item = ProposalBatchInput['items'][number];

const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0)) * 1000) / 1000;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const tidy = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** True when the transcript already had the name we propose (so nothing was corrected). */
/** DIG-129: salt words a doctor leaves out ("clobetasol" for clobetasol propionate). */
const SALT = /^(propionate|furoate|acetate|butylbromide|etabonate|sodium|hydrochloride)$/;

function heardAs(heard: string, name: string): boolean {
  const h = squash(heard);
  const n = squash(name);
  if (!n) return false;
  if (h.includes(n)) return true;
  const [base, ...rest] = name.toLowerCase().trim().split(/\s+/);
  return !!base && rest.length > 0 && rest.every((w) => SALT.test(w)) && h.includes(squash(base));
}

/** An Rx line as a proposal carries it: the id is picked on accept. */
const withoutId = ({ id: _id, ...l }: ReturnType<typeof lineFromText>): ProposedRxLine => l;

const VITAL_KEYS = new Set<string>([
  FIELD.bp,
  FIELD.pulse,
  FIELD.temperature,
  FIELD.weight,
  FIELD.spo2,
  FIELD.rbs,
]);

function fieldItems(note: StructuredNote, specialty: Specialty): Item[] {
  const specs = fieldSpecs(specialty);
  const order = new Map(specs.map((s, i) => [s.key, i]));
  const byKey = new Map<string, { value: string; confidence: number }>();
  for (const f of note.fields) {
    const spec = specs.find((s) => s.key === f.key);
    let value = tidy(f.value);
    if (!spec || !value) continue;
    let confidence = clamp(f.confidence);
    // A chip the model is unsure of is a guess, not something the doctor said: leave it out.
    const choice = !!spec.options || f.key === GASTRO_FIELD.alarmFeatures;
    if (choice && confidence < PROPOSAL_CONFIDENCE_REVIEW) continue;

    if (spec.options) {
      const hit = spec.options.find((o) => o.toLowerCase() === value.toLowerCase());
      if (!hit) continue; // a chip field takes only its own options
      value = hit;
    }
    if (f.key === GASTRO_FIELD.alarmFeatures) {
      const items = value.split(',').map((x) => x.trim().toLowerCase());
      const kept = items.includes(NO_ALARM_FEATURES.toLowerCase())
        ? [NO_ALARM_FEATURES]
        : ALARM_FEATURES.filter((a) => items.includes(a.toLowerCase()));
      if (!kept.length) continue;
      value = kept.join(', ');
    }
    if (VITAL_KEYS.has(f.key)) {
      value = value.replace(/\s*(mmhg|\/min|bpm|kg|%|mg\/dl|°f|f)$/i, '').trim();
      if (vitalWarning(f.key as FieldKey, value)) confidence = Math.min(confidence, DOUBTFUL_NUMBER);
    }
    if (GROWTH_FIELD_KEYS.includes(f.key)) {
      // DIG-119: "75 cm" → "75"; a value outside a child's range is for the doctor to check.
      value = value.replace(/\s*cm$/i, '').trim();
      if (growthWarning(f.key, value)) confidence = Math.min(confidence, DOUBTFUL_NUMBER);
    }
    if (f.key === URO_FIELD.stones) {
      // DIG-131: one tidy line per stone; a stone missing its side, place or a sane size is amber.
      const stones = parseStones(value.replace(/;/g, '\n'));
      const parsed = stones.length > 0 && stones.every((s) => s.side && s.location);
      if (!parsed || stones.some((s) => stoneWarning(s))) confidence = Math.min(confidence, DOUBTFUL_NUMBER);
      // Keep the words as said when a stone can't be read into side · place · size.
      if (parsed) value = stonesValue(stones);
    } else if (f.key.startsWith(`${URO_SECTION}.`) && uroWarning(f.key, value)) {
      confidence = Math.min(confidence, DOUBTFUL_NUMBER);
    } else if (f.key.startsWith(`${URO_SECTION}.`) && uroNumber(value) !== null) {
      value = String(uroNumber(value));
    }
    if (f.key === LESIONS_FIELD) {
      // DIG-133: tidy chip words; a lesion without morphology or site is for the doctor to finish.
      const lesions = parseLesions(value);
      if (!lesions.length || lesions.some(lesionIncomplete))
        confidence = Math.min(confidence, DOUBTFUL_NUMBER);
      if (lesions.length) value = lesionsValue(lesions);
    }
    if (f.key === IPSS_FIELD.total || f.key === IPSS_FIELD.qol) {
      // DIG-130: "14/35" → "14"; anything outside 0–35 (QoL 0–6) is for the doctor to check.
      const n = f.key === IPSS_FIELD.total ? ipssTotal(value) : ipssQol(value);
      if (n === null) confidence = Math.min(confidence, DOUBTFUL_NUMBER);
      else value = String(n);
    }
    if (f.key === PAIN_FIELD.score) {
      // DIG-123: "6/10" → "6"; anything that isn't a whole 0–10 is for the doctor to check.
      const n = painScore(value);
      if (n === null) confidence = Math.min(confidence, DOUBTFUL_NUMBER);
      else value = String(n);
    }
    if (/^eye\.(re|le)_iop$/.test(f.key)) {
      value = value.replace(/\s*mmhg$/i, '').trim();
      const w = iopWarning(value);
      if (w && w !== 'Above 21 mmHg') confidence = Math.min(confidence, DOUBTFUL_NUMBER);
    }

    const prev = byKey.get(f.key);
    byKey.set(
      f.key,
      prev
        ? { value: `${prev.value}; ${value}`, confidence: Math.min(prev.confidence, confidence) }
        : { value, confidence },
    );
  }
  return [...byKey.entries()]
    .sort((a, b) => (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0))
    .map(([key, v]) => {
      const [section, k] = key.split('.') as [string, string];
      return { section, key: k, value: v.value, confidence: v.confidence };
    });
}

const EYE_STORE: Record<'OD' | 'OS' | 'OU', Eye> = { OD: 'RE', OS: 'LE', OU: 'BE' };
const normStrength = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** The catalogue medicine the model named: same generic, the spoken strength if any, own specialty first. */
export function matchMedicine(
  catalogue: readonly Medicine[],
  specialty: Specialty,
  generic: string,
  strength: string | null,
): Medicine | null {
  const g = generic.toLowerCase().trim();
  const same = catalogue
    .filter((m) => m.generic.toLowerCase() === g)
    .sort((a, b) => Number(b.specialty === specialty) - Number(a.specialty === specialty));
  if (!same.length) return null;
  if (strength) return same.find((m) => normStrength(m.strength) === normStrength(strength)) ?? null;
  return same[0] ?? null;
}

function rxItems(note: StructuredNote, specialty: Specialty, catalogue: readonly Medicine[]): Item[] {
  return note.medicines.flatMap((m): Item[] => {
    const generic = tidy(m.generic).toLowerCase();
    if (!generic) return [];
    let confidence = clamp(m.confidence);
    const hit = matchMedicine(catalogue, specialty, generic, tidy(m.strength) || null);
    let line: ProposedRxLine;
    if (hit) {
      line = withoutId(lineFromMedicine(hit, ''));
    } else {
      const l = withoutId(lineFromText([generic, tidy(m.strength)].filter(Boolean).join(' '), ''));
      line = { ...l, form: tidy(m.form) || (SPECIALTY[specialty].layout === 'eye' ? 'Eye drops' : l.form) };
      // Unlisted tablets keep no route, as typed lines do; eye and skin forms need theirs.
      const route = routeOf(line.form);
      if (route !== 'oral') line.route = route;
      confidence = Math.min(confidence, NOT_LISTED);
    }
    if (tidy(m.dose)) line.dose = tidy(m.dose);
    if (tidy(m.frequency)) line.frequency = tidy(m.frequency);
    if (tidy(m.timing)) line.timing = tidy(m.timing);
    if (tidy(m.duration)) line.duration = tidy(m.duration);
    if (line.route === 'eye' && m.eye) line.eye = EYE_STORE[m.eye];
    if (line.route === 'topical' && tidy(m.apply_to)) line.applyTo = tidy(m.apply_to).slice(0, 80);

    const corrected = !heardAs(m.heard, generic);
    if (corrected) confidence = Math.min(confidence, FLAG);
    const notes = [
      hit ? null : 'not on the clinic list',
      corrected ? `heard “${tidy(m.heard)}”` : null,
    ].filter(Boolean);
    const value = `${lineTitle(line)} · ${lineSig({ ...line, id: '' })}${notes.length ? ` (${notes.join('; ')})` : ''}`;
    return [{ ...LIST_PROPOSAL_FIELD.rx_line, value, confidence, payload: { kind: 'rx_line', line } }];
  });
}

/** A test the doctor ordered, as the clinic names it: the specialty chips first, then the lab test list. */
export function matchInvestigation(name: string, specialty: Specialty): InvestigationOrder | null {
  // "Visual field (perimetry)" is the clinic's "Visual field".
  const n = name
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
  const chips = [
    ...INVESTIGATION_CHIPS[specialty],
    ...SPECIALTIES.filter((s) => s !== specialty).flatMap((s) => INVESTIGATION_CHIPS[s]),
  ];
  const chip = chips.find((c) => c.testName.toLowerCase() === n);
  if (chip) return chip;
  const code = matchLabTestName(n);
  const test = code === OTHER_LAB_CODE ? undefined : labTestByCode(code);
  return test ? { testName: test.name, testCode: test.code } : null;
}

function investigationItems(note: StructuredNote, specialty: Specialty): Item[] {
  const seen = new Set<string>();
  return note.investigations.flatMap((t): Item[] => {
    const name = tidy(t.name);
    if (!name) return [];
    let confidence = clamp(t.confidence);
    const hit = matchInvestigation(name, specialty);
    const order: InvestigationOrder = hit ?? { testName: name, testCode: null };
    if (seen.has(order.testName.toLowerCase())) return [];
    seen.add(order.testName.toLowerCase());
    if (!hit) confidence = Math.min(confidence, NOT_LISTED);
    const corrected = !heardAs(t.heard, name) && !heardAs(t.heard, order.testName);
    if (corrected) confidence = Math.min(confidence, FLAG);
    const notes = [
      hit ? null : 'not on the clinic list',
      corrected ? `heard “${tidy(t.heard)}”` : null,
    ].filter(Boolean);
    return [
      {
        ...LIST_PROPOSAL_FIELD.investigation,
        value: `${order.testName}${notes.length ? ` (${notes.join('; ')})` : ''}`,
        confidence,
        payload: { kind: 'investigation', order },
      },
    ];
  });
}

function diagnosisItems(note: StructuredNote, specialty: Specialty): Item[] {
  return note.diagnoses.flatMap((d): Item[] => {
    const label = tidy(d.label);
    if (!label) return [];
    const code = tidy(d.icd10_code).toUpperCase();
    const coded = ICD10_CODE_RE.test(code);
    const diagnosis: Diagnosis = {
      kind: coded ? 'icd10' : 'misc',
      icd10Code: coded ? code : null,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      certainty: d.certainty === 'provisional' ? 'provisional' : 'final',
      ...(SPECIALTY[specialty].layout === 'eye' && d.eye ? { eye: d.eye } : {}),
    };
    const tags = [diagnosis.eye, diagnosis.certainty === 'provisional' ? 'Provisional' : null].filter(
      Boolean,
    );
    return [
      {
        ...LIST_PROPOSAL_FIELD.diagnosis,
        value: `${coded ? `${code} ` : ''}${diagnosis.label}${tags.length ? ` (${tags.join(', ')})` : ''}`,
        confidence: clamp(d.confidence),
        payload: { kind: 'diagnosis', diagnosis },
      },
    ];
  });
}

function followUpItems(note: StructuredNote, now: Date): Item[] {
  const days = note.follow_up_days;
  if (days === null || !Number.isInteger(days) || days < 1 || days > 366) return [];
  const date = followUpDate(days, now);
  return [
    {
      ...LIST_PROPOSAL_FIELD.follow_up,
      value: followUpLabel(date, now),
      confidence: 0.95,
      payload: { kind: 'follow_up', date },
    },
  ];
}

/** The proposals for one dictation, in note order: fields, diagnoses, tests, medicines, follow-up. */
export function proposalsFromStructure(
  note: StructuredNote,
  specialty: Specialty,
  catalogue: readonly Medicine[],
  now: Date,
): Item[] {
  return [
    ...fieldItems(note, specialty),
    ...diagnosisItems(note, specialty),
    ...investigationItems(note, specialty),
    ...rxItems(note, specialty, catalogue),
    ...followUpItems(note, now),
  ].slice(0, MAX_ITEMS);
}
