import type { Diagnosis, InvestigationOrder, RxLineInput } from '../index';
import { FIELD } from './consult-fields';

/**
 * Values proposed by dictation or scanning (DIG-55), waiting for the doctor: Accept, Edit or
 * Reject per field. Accept / Edit writes the value into the note (source Dictated / Scanned,
 * confirmed); nothing proposed reaches the note before that. Dictation (DIG-59) and scanning
 * (DIG-64) create them.
 */

/** Below this a proposal is shown amber, with its alternatives. Same threshold as lab values. */
export const PROPOSAL_CONFIDENCE_REVIEW = 0.85;

export type ProposalSource = 'dictated' | 'scanned';

/**
 * DIG-59: 'field' fills one consult field. The others add to a list on the visit when accepted
 * (a prescription line, an ordered test, a diagnosis) or set the follow-up date; their structured
 * value is in `payload`, and `value` is the readable text the doctor reviews.
 */
export const PROPOSAL_KINDS = ['field', 'rx_line', 'investigation', 'diagnosis', 'follow_up'] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

/** The Rx line a proposal adds; the line id is picked when it is accepted. */
export type ProposedRxLine = Omit<RxLineInput, 'id'>;

export type ProposalPayload =
  | { kind: 'rx_line'; line: ProposedRxLine }
  | { kind: 'investigation'; order: InvestigationOrder }
  | { kind: 'diagnosis'; diagnosis: Diagnosis }
  | { kind: 'follow_up'; date: string };

/** Where list proposals sit in field terms (section.key), for ordering and labels. */
export const LIST_PROPOSAL_FIELD: Record<Exclude<ProposalKind, 'field'>, { section: string; key: string }> = {
  rx_line: { section: 'rx', key: 'medicine' },
  investigation: { section: 'plan', key: 'investigation' },
  diagnosis: { section: 'assessment', key: 'diagnosis' },
  follow_up: { section: 'plan', key: 'follow_up' },
};

export interface FieldProposal {
  id: string;
  visitId: string;
  /** One dictation or one scanned document. */
  batchId: string;
  source: ProposalSource;
  /** Scans: the photo the lines were read from. */
  attachmentId: string | null;
  kind: ProposalKind;
  /** List kinds: what accepting adds. Null for fields. */
  payload: ProposalPayload | null;
  section: string;
  key: string;
  value: string;
  /** 0–1. */
  confidence: number;
  /** Other readings of a doubtful value, e.g. "olopatadine" for "Ola Patadine". */
  alternatives: string[];
  /** The note's value for this field now; a proposal with a different one "replaces current". */
  current: string | null;
  createdAt: string;
}

/**
 * accept: keep the proposed value, or one of its alternatives (`value`).
 * edit: the doctor's own text (`value`). reject: leave the note as it is.
 */
export interface ProposalDecision {
  id: string;
  action: 'accept' | 'edit' | 'reject';
  value?: string;
}

export interface ProposalDecisionsInput {
  decisions: ProposalDecision[];
}

/** What a producer (dictation, scanning) hands over: one batch of proposed values. */
export interface ProposalBatchInput {
  source: ProposalSource;
  attachmentId?: string | null;
  items: {
    section: string;
    key: string;
    value: string;
    confidence: number;
    alternatives?: string[];
    /** Default 'field'. List kinds carry a payload and no alternatives. */
    payload?: ProposalPayload;
  }[];
}

export function proposalKey(p: Pick<FieldProposal, 'section' | 'key'>): string {
  return `${p.section}.${p.key}`;
}

/** True when accepting would overwrite something different already in the note. */
export function replacesCurrent(p: Pick<FieldProposal, 'current' | 'value'>): boolean {
  const cur = (p.current ?? '').trim();
  return cur !== '' && cur !== p.value.trim();
}

export function isLowConfidence(p: Pick<FieldProposal, 'confidence'>): boolean {
  return p.confidence < PROPOSAL_CONFIDENCE_REVIEW;
}

/** "Accept all": confident proposals that don't overwrite anything the doctor wrote. */
export function acceptAllIds(proposals: FieldProposal[]): string[] {
  return proposals.filter((p) => !isLowConfidence(p) && !replacesCurrent(p)).map((p) => p.id);
}

const LABELS: Record<string, string> = {
  [FIELD.complaint]: 'Complaint and history',
  [FIELD.pastMedical]: 'Past medical history',
  [FIELD.procedures]: 'Past procedures',
  [FIELD.allergies]: 'Allergies',
  [FIELD.familySocial]: 'Family and social history',
  [FIELD.bp]: 'BP',
  [FIELD.pulse]: 'Pulse',
  [FIELD.temperature]: 'Temperature (°F)',
  [FIELD.weight]: 'Weight (kg)',
  [FIELD.spo2]: 'SpO₂',
  [FIELD.rbs]: 'RBS',
  [FIELD.generalExam]: 'General examination',
  [FIELD.systemicExam]: 'Systemic and local examination',
  [FIELD.localExam]: 'Local examination',
  [FIELD.cvs]: 'CVS',
  [FIELD.rs]: 'RS',
  [FIELD.cns]: 'CNS',
  [FIELD.pa]: 'P/A',
  [FIELD.systemicOther]: 'Other systems',
  [FIELD.assessment]: 'Assessment',
  [FIELD.plan]: 'Plan',
  [FIELD.advice]: 'Advice',
  'rx.medicine': 'Medicine',
  'plan.investigation': 'Test',
  'assessment.diagnosis': 'Diagnosis',
  'plan.follow_up': 'Follow-up',
  'gastro.per_abdomen': 'Per abdomen',
  'gastro.other_systems': 'Other systems',
  'gastro.alarm_features': 'Alarm features',
  'plan.plan_type': 'Plan type',
  'pain.score': 'Pain score (0–10)',
  'pain.side': 'Pain side',
  'pain.site': 'Pain site',
  'pain.character': 'Pain type',
  'pain.worse_with': 'Pain worse with',
  'ipss.total': 'IPSS total (0–35)',
  'ipss.qol': 'IPSS quality of life (0–6)',
  'uro.prostate_size': 'Prostate size (g)',
  'uro.prostate_consistency': 'Prostate consistency',
  'uro.prostate_nodule': 'Prostate nodule',
  'uro.median_sulcus': 'Median sulcus',
  'uro.qmax': 'Qmax (ml/s)',
  'uro.voided_volume': 'Voided volume (ml)',
  'uro.pvr': 'Post-void residual (ml)',
  'uro.stones': 'Stones',
  'derm.lesions': 'Lesions',
};

const words = (s: string) => {
  const t = s.replace(/_/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** A readable name for a note field, e.g. "eye.re_lens" → "Lens (OD)". */
export function fieldLabel(section: string, key: string): string {
  const known = LABELS[`${section}.${key}`];
  if (known) return known;
  const eye = /^(re|le)_(.+)$/.exec(key);
  if (section === 'eye' && eye) return `${words(eye[2] ?? '')} (${eye[1] === 're' ? 'OD' : 'OS'})`;
  return words(key);
}
