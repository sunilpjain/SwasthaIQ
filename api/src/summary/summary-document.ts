import {
  ageSex,
  buildReview,
  dateRange,
  eyeLabel,
  glassesTable,
  VITALS,
  lineSig,
  lineTitle,
  shortDate,
  specialtyInfo,
  specialtyOrDefault,
  type NoteField,
  type PrintCopyInput,
  type Sex,
  type Specialty,
  type SummaryDocument,
  type SummaryMedicine,
  type SummarySection,
  type VisitDetail,
} from '@swasthyaiq/shared';

export const CLINIC_NAME = 'Arihant Clinic';
export const MEDICATION_SECTION = 'medication-order';
export const GLASSES_SECTION = 'glasses-prescription';
export const VACCINES_SECTION = 'vaccines-due';

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export interface SummaryPatient {
  fullName: string;
  ageYears: number;
  dateOfBirth: string | null;
  sex: Sex;
  allergies: string[];
  /** DIG-125: "Pregnant · 24 w 3 d · EDD …" on the visit day, for every specialty. */
  pregnancy?: string | null;
  /** DIG-120: "Overdue: MMR-1 (from 1 Oct 2026)" on the visit day (paediatrics); optional when printing. */
  vaccinesDue?: string[];
}

export interface SummaryDoctor {
  displayName: string;
  specialty: Specialty | null;
  qualifications: string | null;
  registrationNo: string | null;
}

/**
 * The A4 consultation summary (DIG-29 layout) from the latest version of a visit. The sections
 * come from the same builder as the on-phone review, so both always agree.
 */
export function buildSummaryDocument(
  visit: VisitDetail,
  patient: SummaryPatient,
  doctor: SummaryDoctor,
): SummaryDocument {
  const fields: Record<string, NoteField> = {};
  for (const f of visit.fields) fields[`${f.section}.${f.key}`] = f;
  const review = buildReview({
    specialty: specialtyOrDefault(doctor.specialty),
    fields,
    diagnoses: visit.diagnoses,
    investigations: visit.investigations,
    followUp: visit.followUp,
    knownAllergies: patient.allergies,
    now: new Date(`${visit.visitDate}T06:30:00Z`), // noon IST on the visit day
  });

  const medicines: SummaryMedicine[] = visit.rxLines.map((l) => {
    const eye = eyeLabel(l.eye);
    const dates = dateRange(l.duration, visit.visitDate);
    return {
      id: l.id,
      drug: `${lineTitle(l)}${eye ? ` · ${eye}` : ''}`,
      instruction: [
        lineSig({ ...l, eye: null, route: l.route === 'eye' ? null : l.route }),
        dates,
        l.instructionsEn,
      ]
        .filter(Boolean)
        .join(' · '),
      taper: l.taper,
      local: l.instructionsLocal,
      localLanguage: l.instructionsLocal
        ? (l.instructionsLanguage as SummaryMedicine['localLanguage'])
        : null,
    };
  });

  const sections: SummarySection[] = [];
  // DIG-125: first, and never left off a printout: it matters to whoever reads the prescription.
  if (patient.pregnancy) {
    sections.push({ id: 'pregnancy', title: 'Pregnancy', lines: [patient.pregnancy], required: true });
  }
  const glasses = specialtyInfo(doctor.specialty).layout === 'eye' ? glassesTable(fields) : null;
  for (const s of review.sections) {
    const id = slug(s.title);
    if (id === GLASSES_SECTION && glasses) {
      sections.push({
        id,
        title: s.title,
        lines: glasses.details,
        table: { head: glasses.head, rows: glasses.rows },
      });
      continue;
    }
    sections.push({ id, title: s.title, lines: s.lines.map((l) => l.text) });
    // DIG-29 order: … diagnosis → investigation order → medication order → plan, advice, follow-up.
    if (id === 'investigation-order') sections.push(medication(medicines));
  }
  if (medicines.length && !sections.some((s) => s.id === MEDICATION_SECTION)) {
    const at = sections.findIndex((s) => /plan|advice|follow-up|review-after/.test(s.id));
    sections.splice(at === -1 ? sections.length : at, 0, medication(medicines));
  }
  if (!medicines.length) {
    const i = sections.findIndex((s) => s.id === MEDICATION_SECTION);
    if (i !== -1) sections.splice(i, 1);
  }

  // DIG-104: never left off a printout: vitals (when recorded), the medication order and the plan.
  const hasVitals = VITALS.some((x) => fields[x.key]?.value.trim());
  for (const s of sections) {
    if (
      s.id === MEDICATION_SECTION ||
      s.id === 'plan' ||
      s.id === 'action-plan' ||
      (s.id === 'physical-evaluation' && hasVitals)
    ) {
      s.required = true;
    }
  }

  // DIG-120: after the medication order, before the plan; the doctor can leave it off.
  if (patient.vaccinesDue?.length) {
    const at = sections.findIndex((s) => /plan|advice|follow-up|review-after/.test(s.id));
    sections.splice(at === -1 ? sections.length : at, 0, {
      id: VACCINES_SECTION,
      title: 'Vaccines due',
      lines: patient.vaccinesDue,
    });
  }

  // DIG-105: the glasses prescription follows the medication order.
  const gi = sections.findIndex((s) => s.id === GLASSES_SECTION);
  const mi = sections.findIndex((s) => s.id === MEDICATION_SECTION);
  if (gi !== -1 && mi > gi) sections.splice(mi, 0, ...sections.splice(gi, 1));

  return {
    visitId: visit.id,
    version: visit.version,
    status: visit.status,
    clinic: CLINIC_NAME,
    doctor: {
      name: doctor.displayName,
      qualifications: doctor.qualifications,
      specialty: doctor.specialty,
      registration: `Reg. No. ${doctor.registrationNo ?? '00000'} (sample — not a real registration number)`,
    },
    patient: {
      name: patient.fullName,
      // DIG-116: the age on the visit day, so a reprint years later still matches.
      ageSex: ageSex(patient, visit.visitDate),
      date: shortDate(visit.visitDate, true),
    },
    sections,
    signedAt: visit.editedAt ?? visit.signedAt,
  };
}

function medication(medicines: SummaryMedicine[]): SummarySection {
  return { id: MEDICATION_SECTION, title: 'Medication order', lines: [], medicines };
}

export class PrintCopyMismatch extends Error {}

/** DIG-104: the sections actually hidden: known, optional ones only. */
export function effectiveHidden(doc: SummaryDocument, hidden: string[]): string[] {
  return doc.sections.filter((s) => !s.required && hidden.includes(s.id)).map((s) => s.id);
}

/** DIG-104: a copy of the document without the hidden sections. */
export function withoutSections(doc: SummaryDocument, hidden: string[]): SummaryDocument {
  const drop = new Set(effectiveHidden(doc, hidden));
  return drop.size ? { ...doc, sections: doc.sections.filter((s) => !drop.has(s.id)) } : doc;
}

/**
 * Applies the doctor's print-copy edits (DIG-73) to a copy of the document. Only existing
 * sections and medicines can be reworded; nothing is added, and the visit is not changed.
 */
export function applyPrintCopy(doc: SummaryDocument, edits: PrintCopyInput): SummaryDocument {
  if (edits.version !== doc.version) throw new PrintCopyMismatch('version');
  const sections = doc.sections.map((s) => ({ ...s, medicines: s.medicines?.map((m) => ({ ...m })) }));
  for (const e of edits.sections) {
    const s = sections.find((x) => x.id === e.id);
    if (!s) throw new PrintCopyMismatch(`section ${e.id}`);
    s.lines = e.lines.map((l) => l.trim()).filter(Boolean);
  }
  const meds = sections.find((s) => s.id === MEDICATION_SECTION)?.medicines ?? [];
  for (const e of edits.medicines ?? []) {
    const m = meds.find((x) => x.id === e.id);
    if (!m) throw new PrintCopyMismatch(`medicine ${e.id}`);
    m.instruction = e.instruction.trim();
    m.local = e.local?.trim() || null;
    if (!m.local) m.localLanguage = null;
  }
  return { ...doc, sections };
}
