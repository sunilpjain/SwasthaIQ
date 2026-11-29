import {
  addLines,
  EYE_FIELD,
  FIELD,
  followUpDate,
  GASTRO_FIELD,
  lineFromMedicine,
  linesFromLastRx,
  type Diagnosis,
  type InvestigationOrder,
  type Medicine,
  type OrderSetLine,
  type RxLineInput,
  type VisitDetail,
} from '@swasthyaiq/shared';

/**
 * Doctor templates and "Copy from last visit" (DIG-54), so a routine follow-up takes under a
 * minute to note. DRAFT templates for the doctors to confirm. Applying fills only what is still
 * empty and adds missing diagnoses, tests and medicines; every value is then an ordinary typed
 * edit (source Typed) the doctor can change.
 */

export interface ConsultTemplate {
  id: string;
  /** Whose template it is (username). */
  doctor: 'saiyam' | 'samradnyee';
  name: string;
  /** One line shown in the picker. */
  description: string;
  fields: Record<string, string>;
  diagnoses: Diagnosis[];
  investigations: InvestigationOrder[];
  /** Catalogue medicines (DIG-69) with the template's own sig where it differs. */
  rx: OrderSetLine[];
  followUpDays: number | null;
}

export const TEMPLATES: ConsultTemplate[] = [
  {
    id: 'gerd-follow-up',
    doctor: 'saiyam',
    name: 'GERD follow-up',
    description: 'Heartburn review on PPI · K21.9 · pantoprazole 8 weeks · review in 4 weeks',
    fields: {
      [FIELD.complaint]: 'Follow-up for GERD. Heartburn since last visit: better / same / worse.',
      [GASTRO_FIELD.planType]: 'Medical',
      [FIELD.plan]: 'Continue PPI; review with symptoms in 4 weeks',
      [FIELD.advice]:
        'Small, frequent meals; no late dinner; avoid spicy and oily food; raise the head end of the bed',
    },
    diagnoses: [
      {
        kind: 'icd10',
        icd10Code: 'K21.9',
        label: 'Gastro-esophageal reflux disease without esophagitis',
        role: 'primary',
        certainty: 'final',
      },
    ],
    investigations: [],
    rx: [{ medicineId: 'pantoprazole-40-tab', duration: '8 weeks' }],
    followUpDays: 28,
  },
  {
    id: 'post-lap-chole-review',
    doctor: 'saiyam',
    name: 'Post-lap chole review',
    description: 'Post-op review after laparoscopic cholecystectomy · review in 2 weeks',
    fields: {
      [FIELD.complaint]: 'Post-op review after laparoscopic cholecystectomy. Pain: ___. Wound: ___.',
      [GASTRO_FIELD.perAbdomen]: 'Port sites healthy; soft, non-tender',
      [FIELD.plan]: 'Wound check; histopathology report review',
      [FIELD.advice]: 'Normal diet as tolerated; no heavy lifting for 4 weeks; keep port sites dry',
    },
    diagnoses: [
      { kind: 'misc', icd10Code: null, label: 'Post laparoscopic cholecystectomy review', role: 'primary' },
    ],
    investigations: [],
    rx: [{ medicineId: 'paracetamol-650-tab' }],
    followUpDays: 14,
  },
  {
    id: 'post-cataract-day-7',
    doctor: 'samradnyee',
    name: 'Post-cataract day 7',
    description: 'Post-op day 7 · drops as per post-cataract set · review in 3 weeks',
    fields: {
      [EYE_FIELD.purpose]: 'Post-op',
      [FIELD.complaint]: 'Post-op day 7 after cataract surgery. Pain / redness / discharge: ___.',
      [FIELD.plan]: 'Continue drops as advised; refraction at 4 weeks',
      [FIELD.advice]: 'No rubbing; no water in the eye for 2 weeks; wear the shield at night',
    },
    diagnoses: [
      { kind: 'misc', icd10Code: null, label: 'Post-cataract surgery review, day 7', role: 'primary' },
    ],
    investigations: [],
    rx: [
      { medicineId: 'moxifloxacin-05-drops' },
      { medicineId: 'prednisolone-1-drops' },
      { medicineId: 'nepafenac-01-drops' },
    ],
    followUpDays: 21,
  },
  {
    id: 'glaucoma-follow-up',
    doctor: 'samradnyee',
    name: 'Glaucoma follow-up',
    description: 'POAG review · H40.1130 · latanoprost · visual field · review in 3 months',
    fields: {
      [EYE_FIELD.purpose]: 'Review',
      [FIELD.complaint]: 'Glaucoma review. Using drops regularly: yes / no. Side effects: ___.',
      [EYE_FIELD.iopMethod]: 'Applanation',
      [FIELD.plan]: 'Continue drops; IOP and fields at review',
      [FIELD.advice]: 'Use the drops every night without a gap; bring the drops to every visit',
    },
    diagnoses: [
      {
        kind: 'icd10',
        icd10Code: 'H40.1130',
        label: 'Primary open-angle glaucoma, bilateral, stage unspecified',
        role: 'primary',
        certainty: 'final',
        eye: 'OU',
      },
    ],
    investigations: [{ testName: 'Visual field', testCode: null }],
    rx: [{ medicineId: 'latanoprost-0005-drops' }],
    followUpDays: 90,
  },
];

export function templatesFor(username: string | undefined): ConsultTemplate[] {
  return TEMPLATES.filter((t) => t.doctor === username);
}

/** What applying or copying changes; the screen hands each part to the draft store. */
export interface NotePatch {
  /** Field key → value, for fields that are empty now. */
  fields: Record<string, string>;
  /** The whole new list, or undefined when nothing is added. */
  diagnoses?: Diagnosis[];
  investigations?: InvestigationOrder[];
  rxLines?: RxLineInput[];
  followUp?: string;
}

export interface NoteNow {
  value: (key: string) => string;
  diagnoses: Diagnosis[];
  investigations: InvestigationOrder[];
  rxLines: RxLineInput[];
  followUp: string | null;
}

const sameDiagnosis = (a: Diagnosis, b: Diagnosis) =>
  a.kind === b.kind &&
  (a.kind === 'icd10' ? a.icd10Code === b.icd10Code : a.label.toLowerCase() === b.label.toLowerCase());

function addDiagnoses(current: Diagnosis[], added: Diagnosis[], today: string): Diagnosis[] | undefined {
  const fresh = added.filter((d) => !current.some((c) => sameDiagnosis(c, d)));
  if (!fresh.length) return undefined;
  const hasPrimary = current.some((d) => (d.role ?? 'primary') === 'primary');
  return [
    ...current,
    ...fresh.map((d, i) => ({
      ...d,
      role: hasPrimary || i > 0 ? ('comorbidity' as const) : (d.role ?? 'primary'),
      diagnosedOn: d.diagnosedOn ?? today,
    })),
  ];
}

function emptyFields(now: NoteNow, values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (v.trim() && !now.value(k).trim()) out[k] = v;
  return out;
}

/** DIG-54: a template over the current note. Nothing typed already is overwritten. */
export function applyTemplate(
  now: NoteNow,
  t: ConsultTemplate,
  catalogue: Medicine[],
  today: Date,
  newId: () => string,
): NotePatch {
  const patch: NotePatch = { fields: emptyFields(now, t.fields) };
  const day = followUpDate(0, today);
  patch.diagnoses = addDiagnoses(now.diagnoses, t.diagnoses, day);
  const tests = t.investigations.filter(
    (x) => !now.investigations.some((c) => c.testName.toLowerCase() === x.testName.toLowerCase()),
  );
  if (tests.length) patch.investigations = [...now.investigations, ...tests];
  const lines = t.rx.flatMap(({ medicineId, ...sig }) => {
    const m = catalogue.find((x) => x.id === medicineId);
    return m ? [lineFromMedicine(m, newId(), sig)] : [];
  });
  const rx = addLines(now.rxLines, lines);
  if (rx.length > now.rxLines.length) patch.rxLines = rx;
  if (t.followUpDays !== null && !now.followUp) patch.followUp = followUpDate(t.followUpDays, today);
  return patch;
}

/** The health-history fields copied from the last visit (not today's complaint or examination). */
export const COPIED_HISTORY = [FIELD.pastMedical, FIELD.procedures, FIELD.familySocial];

/**
 * DIG-54: copy history, medicines and diagnoses from the doctor's own last signed visit (its
 * latest version). Copied diagnoses keep the date they were made; medicines become new lines.
 */
export function copyFromVisit(now: NoteNow, last: VisitDetail, today: Date, newId: () => string): NotePatch {
  const values: Record<string, string> = {};
  for (const f of last.fields) {
    const key = `${f.section}.${f.key}`;
    if (COPIED_HISTORY.includes(key as (typeof COPIED_HISTORY)[number])) values[key] = f.value;
  }
  const patch: NotePatch = { fields: emptyFields(now, values) };
  patch.diagnoses = addDiagnoses(
    now.diagnoses,
    last.diagnoses.map((d) => ({ ...d })),
    followUpDate(0, today),
  );
  const rx = addLines(now.rxLines, linesFromLastRx(last.rxLines, newId));
  if (rx.length > now.rxLines.length) patch.rxLines = rx;
  return patch;
}

/** "Filled 4 fields, added 1 diagnosis and 2 medicines" (or "Nothing to add"). */
export function patchSummary(p: NotePatch, now: NoteNow): string {
  const parts: string[] = [];
  const n = Object.keys(p.fields).length;
  const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  if (n) parts.push(`filled ${plural(n, 'field')}`);
  const added: string[] = [];
  if (p.diagnoses)
    added.push(
      plural(p.diagnoses.length - now.diagnoses.length, 'diagnosis').replace('diagnosiss', 'diagnoses'),
    );
  if (p.investigations) added.push(plural(p.investigations.length - now.investigations.length, 'test'));
  if (p.rxLines) added.push(plural(p.rxLines.length - now.rxLines.length, 'medicine'));
  if (added.length) parts.push(`added ${added.join(', ')}`);
  if (p.followUp) parts.push('set the follow-up');
  if (!parts.length) return 'Nothing to add: those parts are already filled.';
  const text = parts.join('; ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}. Check and edit before signing.`;
}
