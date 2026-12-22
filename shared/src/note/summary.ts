import type { CaptureSource, Diagnosis, InvestigationOrder, RxLineInput, Specialty } from '../index';
import { shortDate } from './time';
import { FIELD, followUpLabel, SYSTEMIC_ROWS, VITALS, vitalWarning } from './consult-fields';
import type { NoteField } from './fields';
import { EXAM_ROWS, EYE_FIELD, eyeKey, iopWarning, VISION_ROWS } from './eye-fields';
import { GASTRO_FIELD } from './gastro-fields';
import { painLine } from './pain-fields';
import { ipssLine } from './ipss';
import { severityLine } from './skin-severity';
import { urologyLines } from './urology-fields';
import { lesionLines } from './lesions';
import { sideLabel } from './body-side';
import { milestoneFor, RECOVERY_FIELD, tidyRom } from './recovery';
import { DEVELOPMENT_SECTION, developmentNoteLines } from '../development/milestones';
import { glassesTable, glassesWarnings } from './glasses';
import { linesMissingEye } from './rx-checks';
import { lineSig, lineTitle } from './rx-lines';
import { specialtyInfo } from '../specialty';

/**
 * The on-phone review before signing (DIG-95), in the DIG-29 summary order. Built from the draft
 * as plain data so it can be tested; the A4 PDF with the prescription is DIG-73.
 */

export interface ReviewLine {
  text: string;
  /** Shown as a badge when not typed (dictated / scanned values must be confirmed to sign). */
  source?: CaptureSource;
}

export interface ReviewSection {
  title: string;
  lines: ReviewLine[];
}

export interface ReviewInput {
  specialty: Specialty;
  fields: Record<string, NoteField>;
  diagnoses: Diagnosis[];
  investigations: InvestigationOrder[];
  /** The prescription (DIG-70). */
  rxLines?: RxLineInput[];
  /** Advisory Rx warnings (DIG-71), shown with the others; they never block. */
  rxWarnings?: string[];
  followUp: string | null;
  knownAllergies: string[];
  now: Date;
  /** DIG-55: dictated or scanned values still waiting for Accept / Edit / Reject. */
  pendingProposals?: number;
}

export interface Review {
  sections: ReviewSection[];
  /** Stop signing until fixed (the API refuses too). */
  blocking: string[];
  /** Shown, never block: the doctor decides. */
  warnings: string[];
}

const ROLE = { primary: 'Primary', comorbidity: 'Co-morbidity' } as const;
const CERTAINTY = { provisional: 'Provisional', final: 'Final' } as const;

function line(fields: Record<string, NoteField>, key: string, label?: string): ReviewLine | null {
  const f = fields[key];
  const v = f?.value.trim();
  if (!f || !v) return null;
  return { text: label ? `${label}: ${v}` : v, ...(f.source !== 'typed' ? { source: f.source } : {}) };
}

function lines(...items: (ReviewLine | null)[]): ReviewLine[] {
  return items.filter((x): x is ReviewLine => x !== null);
}

/** "ROM 0–80° · Partial weight-bearing" and "Reached: Walking with walker, Stairs with support". */
function recoveryLines(f: Record<string, NoteField>): ReviewLine[] {
  const v = (k: string) => f[k]?.value.trim() ?? '';
  const rom = v(RECOVERY_FIELD.rom);
  const wb = v(RECOVERY_FIELD.weightBearing);
  const reached = Object.keys(f)
    .filter((k) => k.startsWith('recovery.ms_') && v(k))
    .map((k) => milestoneFor(k.slice('recovery.'.length))?.label)
    .filter((x): x is string => !!x);
  const status = [rom ? `ROM ${tidyRom(rom)}°` : null, wb ? `${wb} weight-bearing` : null].filter(Boolean);
  return lines(
    status.length ? { text: status.join(' · ') } : null,
    reached.length ? { text: `Reached: ${reached.join(', ')}` } : null,
  );
}

/** DIG-121: "Achieved: Walks alone (14 m)" and "Not yet: Runs". */
function developmentLines(f: Record<string, NoteField>): ReviewLine[] {
  const prefix = `${DEVELOPMENT_SECTION}.`;
  const values: Record<string, string> = {};
  for (const [k, field] of Object.entries(f))
    if (k.startsWith(prefix)) values[k.slice(prefix.length)] = field.value;
  return developmentNoteLines(values).map((text) => ({ text }));
}

export function diagnosisLine(d: Diagnosis): string {
  const code = d.kind === 'icd10' ? d.icd10Code : 'Misc';
  const tags = [d.eye, sideLabel(d.side), ROLE[d.role ?? 'comorbidity'], CERTAINTY[d.certainty ?? 'final']]
    .filter(Boolean)
    .join(' · ');
  return `${code} ${d.label} — ${tags}`;
}

function vitalsLine(fields: Record<string, NoteField>): ReviewLine | null {
  const parts = VITALS.map((v) => {
    const value = fields[v.key]?.value.trim();
    return value ? `${v.label} ${value} ${v.unit}` : null;
  }).filter(Boolean);
  return parts.length ? { text: parts.join(' · ') } : null;
}

function pair(fields: Record<string, NoteField>, key: string, label: string, unit = ''): ReviewLine | null {
  const od = fields[eyeKey('OD', key)]?.value.trim();
  const os = fields[eyeKey('OS', key)]?.value.trim();
  if (!od && !os) return null;
  return { text: `${label}: OD ${od || '—'}${unit} · OS ${os || '—'}${unit}` };
}

export function buildReview(input: ReviewInput): Review {
  const f = input.fields;
  const eye = specialtyInfo(input.specialty).layout === 'eye';
  const allergy = [
    input.knownAllergies.length ? `Known: ${input.knownAllergies.join(', ')}` : 'No known allergies',
    f[FIELD.allergies]?.value.trim(),
  ].filter(Boolean) as string[];

  const sections: ReviewSection[] = [];
  const add = (title: string, l: ReviewLine[]) => {
    if (l.length) sections.push({ title, lines: l });
  };

  if (eye) add('Purpose of visit', lines(line(f, EYE_FIELD.purpose)));
  add(
    eye ? 'Main complaints & history' : 'Chief complaints & history of present illness',
    (f[FIELD.complaint]?.value ?? '')
      .split('\n')
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text) => ({
        text,
        ...(f[FIELD.complaint]?.source !== 'typed' ? { source: f[FIELD.complaint]!.source } : {}),
      })),
  );
  add(
    'Health history',
    lines(line(f, FIELD.pastMedical, 'Past medical history'), line(f, FIELD.procedures, 'Procedures')),
  );
  add(
    'Allergy',
    allergy.map((text) => ({ text })),
  );
  add('Family & social history', lines(line(f, FIELD.familySocial)));

  if (eye) {
    add('Vision & refraction', lines(...VISION_ROWS.map((r) => pair(f, r.key, r.label))));
    const iop = pair(f, 'iop', 'IOP', ' mmHg');
    const how = [f[EYE_FIELD.iopMethod]?.value, f[EYE_FIELD.iopTime]?.value]
      .filter((x) => x?.trim())
      .join(', ');
    add('IOP', iop ? [{ text: how ? `${iop.text} (${how})` : iop.text }] : []);
    add(
      'Examination',
      lines(
        ...EXAM_ROWS.slice(0, 2).map((r) => pair(f, r.key, r.label)),
        line(f, EYE_FIELD.coverTest, 'Cover test'),
        ...EXAM_ROWS.slice(2).map((r) => pair(f, r.key, r.label)),
        line(f, EYE_FIELD.examNotes, 'Notes'),
      ),
    );
    const dil = f[EYE_FIELD.dilatation]?.value.trim();
    add(
      'Dilatation',
      dil ? [{ text: [dil, f[EYE_FIELD.dilatationDrug]?.value.trim()].filter(Boolean).join(' · ') }] : [],
    );
    add('Physical evaluation', lines(vitalsLine(f)));
  } else {
    add('Physical evaluation', lines(vitalsLine(f), line(f, FIELD.generalExam, 'General')));
  }
  // DIG-135: local examination on its own, then one line per system, for every specialty. Older
  // visits keep their combined boxes (exam.systemic, gastro.other_systems).
  add('Local examination', lines(line(f, FIELD.localExam)));
  add(
    'Systemic examination',
    lines(
      line(f, FIELD.systemicExam),
      ...SYSTEMIC_ROWS.flatMap((r) =>
        r.key === FIELD.pa
          ? [line(f, r.key, r.label), line(f, GASTRO_FIELD.perAbdomen, 'Per abdomen')]
          : [line(f, r.key, r.label)],
      ),
      line(f, GASTRO_FIELD.otherSystems, 'Other systems'),
      line(f, GASTRO_FIELD.alarmFeatures, 'Alarm features'),
    ),
  );

  // DIG-123: one line, whichever doctor recorded it.
  const pain = painLine(f);
  add('Pain', pain ? [{ text: pain }] : []);
  // DIG-130: "IPSS 14/35 (moderate), QoL 4".
  const ipss = ipssLine(f);
  add('IPSS', ipss ? [{ text: ipss }] : []);
  // DIG-134: "PASI 8.4 · DLQI 6/30".
  const severity = severityLine(f);
  add('Severity', severity ? [{ text: severity }] : []);
  // DIG-131: prostate, uroflowmetry and stones.
  add('Urology findings', urologyLines(f));
  // DIG-133: one line per lesion.
  add('Lesions', lesionLines(f));
  // DIG-124: what was recorded against the recovery plan at this visit.
  add('Recovery', recoveryLines(f));
  add('Development', developmentLines(f));

  add(
    'Diagnosis (ICD-10)',
    input.diagnoses.map((d) => ({ text: diagnosisLine(d) })),
  );
  add('Assessment', lines(line(f, FIELD.assessment)));
  if (eye) {
    const surgery = [f[EYE_FIELD.surgeryEye]?.value.trim(), f[EYE_FIELD.surgeryIol]?.value.trim()].filter(
      Boolean,
    );
    add('Surgery plan', surgery.length ? [{ text: surgery.join(' · IOL: ') }] : []);
  }
  add(
    'Investigation order',
    input.investigations.map((t) => ({ text: t.testName })),
  );
  if (eye) {
    // DIG-105: the spectacle prescription, one line per eye plus the details.
    const g = glassesTable(f);
    if (g) {
      add('Glasses prescription', [
        ...g.rows.map((r) => ({ text: r.map((c, i) => (i === 0 ? c : `${g.head[i]} ${c}`)).join(' · ') })),
        ...g.details.map((t) => ({ text: t })),
      ]);
    }
  }
  add(
    'Medication order',
    (input.rxLines ?? []).map((l) => ({ text: `${lineTitle(l)} — ${lineSig(l)}` })),
  );
  add(eye ? 'Action plan' : 'Plan', lines(line(f, GASTRO_FIELD.planType), line(f, FIELD.plan)));
  add('Advice', lines(line(f, FIELD.advice)));
  if (input.followUp) {
    add(eye ? 'Review after' : 'Follow-up', [
      { text: `${followUpLabel(input.followUp, input.now)} (${shortDate(input.followUp, true)})` },
    ]);
  }

  const blocking: string[] = [];
  if (input.diagnoses.length === 0) blocking.push('Add at least one diagnosis (ICD-10 or Misc).');
  const unconfirmed = Object.entries(f).filter(
    ([, v]) => v.source !== 'typed' && !v.confirmed && v.value.trim(),
  );
  if (unconfirmed.length)
    blocking.push(
      `Confirm ${unconfirmed.length} dictated or scanned value${unconfirmed.length === 1 ? '' : 's'}.`,
    );

  const waiting = input.pendingProposals ?? 0;
  if (waiting)
    blocking.push(
      `Review ${waiting} dictated or scanned value${waiting === 1 ? '' : 's'}: accept, edit or reject.`,
    );

  const noEye = linesMissingEye(input.rxLines ?? []).length;
  if (noEye) {
    blocking.push(`Choose the eye (OD, OS or OU) for ${noEye} eye medicine${noEye === 1 ? '' : 's'}.`);
  }

  const warnings: string[] = [...(input.rxWarnings ?? [])];
  if (!f[FIELD.complaint]?.value.trim()) warnings.push('No complaint or history written.');
  for (const v of VITALS) {
    const w = vitalWarning(v.key, f[v.key]?.value ?? '');
    if (w) warnings.push(`${v.label}: ${w}.`);
  }
  if (eye) {
    for (const side of ['OD', 'OS'] as const) {
      const w = iopWarning(f[eyeKey(side, 'iop')]?.value ?? '');
      if (w) warnings.push(`IOP ${side}: ${w}.`);
    }
  }
  if (eye) warnings.push(...glassesWarnings(f).map((w) => `Glasses: ${w}`));
  if (!input.followUp) warnings.push(eye ? 'No review date set.' : 'No follow-up set.');

  return { sections, blocking, warnings };
}

/** "SIGN-NET" offline, "SIGN-503" from the server: a short code, never raw error text (state S9). */
export function signErrorCode(status: number, code: string): string {
  if (code === 'not_saved') return 'SIGN-SAVE';
  if (code === 'network' || status === 0) return 'SIGN-NET';
  return `SIGN-${status}`;
}
