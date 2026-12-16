import type { NoteField } from './fields';

/**
 * DIG-134: psoriasis severity (PASI) and its effect on daily life (DLQI), for dermatology. Stored
 * as ordinary consult fields ("pasi.head_e" …, "dlqi.q1" …), so they lock with the signed visit;
 * either can be left out. Scoring is fixed code with test tables, never AI.
 *
 * Licence: the DLQI is copyrighted (© Dermatology Life Quality Index, A.Y. Finlay and G.K. Khan,
 * Cardiff University, 1992). It is free to use in routine clinical care, but its terms must be
 * checked, and permission sought, before any product or commercial use. The app only shows short
 * topic labels, not the questionnaire wording: the doctor asks the official questions.
 */
export const PASI_SECTION = 'pasi';
export const DLQI_SECTION = 'dlqi';

// ------------------------------------------------------------------------------------- PASI

/** The four body regions with their standard weights (share of body surface). */
export const PASI_REGIONS = [
  { id: 'head', label: 'Head', weight: 0.1 },
  { id: 'upper', label: 'Upper limbs', weight: 0.2 },
  { id: 'trunk', label: 'Trunk', weight: 0.3 },
  { id: 'lower', label: 'Lower limbs', weight: 0.4 },
] as const;
export type PasiRegion = (typeof PASI_REGIONS)[number]['id'];

/** Erythema, induration and scaling (0–4 each), and area (0–6). */
export const PASI_PARTS = [
  { id: 'e', label: 'Erythema', max: 4 },
  { id: 'i', label: 'Induration', max: 4 },
  { id: 's', label: 'Scaling', max: 4 },
  { id: 'a', label: 'Area', max: 6 },
] as const;
export type PasiPart = (typeof PASI_PARTS)[number]['id'];

/** Severity 0–4. */
export const PASI_SEVERITY = ['None', 'Slight', 'Moderate', 'Marked', 'Very marked'] as const;
/** Area score 0–6 = share of the region affected. */
export const PASI_AREA = ['0%', '<10%', '10–29%', '30–49%', '50–69%', '70–89%', '90–100%'] as const;

export const pasiKey = (region: PasiRegion, part: PasiPart) => `${PASI_SECTION}.${region}_${part}`;

export const PASI_FIELD_KEYS: string[] = PASI_REGIONS.flatMap((r) =>
  PASI_PARTS.map((p) => pasiKey(r.id, p.id)),
);

type Fields = Record<string, Pick<NoteField, 'value'> | undefined>;

function whole(value: string | null | undefined, max: number): number | null {
  const m = /^\s*(\d{1,2})\s*$/.exec(value ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n <= max ? n : null;
}

export interface PasiResult {
  /** 0–72, one decimal; null while some region is only partly scored. */
  total: number | null;
  /** Regions with all four parts scored. */
  scored: number;
  /** Regions with some but not all parts. */
  partial: number;
}

/**
 * PASI = Σ weight × (E + I + S) × area, over the four regions. A region left completely blank
 * counts as clear (0), so a doctor scores only the affected regions; a region with some parts
 * filled and others blank is incomplete.
 */
export function pasiResult(fields: Fields): PasiResult | null {
  let total = 0;
  let scored = 0;
  let partial = 0;
  for (const r of PASI_REGIONS) {
    const v = PASI_PARTS.map((p) => whole(fields[pasiKey(r.id, p.id)]?.value, p.max));
    const filled = v.filter((x) => x !== null).length;
    if (!filled) continue;
    if (filled < PASI_PARTS.length) {
      partial += 1;
      continue;
    }
    const [e, i, s, a] = v as number[];
    total += r.weight * (e! + i! + s!) * a!;
    scored += 1;
  }
  if (!scored && !partial) return null;
  return { total: partial ? null : Math.round(total * 10) / 10, scored, partial };
}

/** "8.4", "0", "12" — one decimal, without a trailing ".0". */
export const pasiText = (n: number) => String(Math.round(n * 10) / 10);

// ------------------------------------------------------------------------------------- DLQI

/**
 * The ten DLQI items, by topic only (see the licence note above). Each is answered 0–3 for the
 * last week; "not relevant" scores 0.
 */
export const DLQI_QUESTIONS = [
  { key: 'dlqi.q1', short: 'Itch, soreness, pain' },
  { key: 'dlqi.q2', short: 'Embarrassment' },
  { key: 'dlqi.q3', short: 'Shopping, home, garden' },
  { key: 'dlqi.q4', short: 'Clothes' },
  { key: 'dlqi.q5', short: 'Social and leisure' },
  { key: 'dlqi.q6', short: 'Sport' },
  { key: 'dlqi.q7', short: 'Work or study' },
  { key: 'dlqi.q8', short: 'Partner, friends, relatives' },
  { key: 'dlqi.q9', short: 'Sexual difficulties' },
  { key: 'dlqi.q10', short: 'Treatment problems' },
] as const;

export const DLQI_FIELD_KEYS: string[] = DLQI_QUESTIONS.map((q) => q.key);

/** Answer labels, score = index. */
export const DLQI_ANSWERS = ['Not at all / not relevant', 'A little', 'A lot', 'Very much'] as const;

export type DlqiBand =
  'no effect' | 'small effect' | 'moderate effect' | 'very large effect' | 'extremely large effect';

/** 0–1 no effect, 2–5 small, 6–10 moderate, 11–20 very large, 21–30 extremely large. */
export function dlqiBand(total: number): DlqiBand {
  if (total <= 1) return 'no effect';
  if (total <= 5) return 'small effect';
  if (total <= 10) return 'moderate effect';
  if (total <= 20) return 'very large effect';
  return 'extremely large effect';
}

export interface DlqiResult {
  /** 0–30; null while only some questions are answered. */
  total: number | null;
  band: DlqiBand | null;
  answered: number;
}

export function dlqiResult(fields: Fields): DlqiResult | null {
  const answers = DLQI_QUESTIONS.map((q) => whole(fields[q.key]?.value, 3));
  const answered = answers.filter((a) => a !== null).length;
  if (!answered) return null;
  if (answered < DLQI_QUESTIONS.length) return { total: null, band: null, answered };
  const total = answers.reduce<number>((s, a) => s + (a ?? 0), 0);
  return { total, band: dlqiBand(total), answered };
}

// ----------------------------------------------------------------------------- note and summary

/** Note and print: "PASI 8.4 · DLQI 6/30", with "incomplete" for a partly filled score. */
export function severityLine(fields: Fields): string | null {
  const p = pasiResult(fields);
  const d = dlqiResult(fields);
  const parts = [
    p ? (p.total === null ? 'PASI incomplete' : `PASI ${pasiText(p.total)}`) : null,
    d ? (d.total === null ? `DLQI incomplete (${d.answered} of 10)` : `DLQI ${d.total}/30`) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export const SEVERITY_FIELD_KEYS: string[] = [...PASI_FIELD_KEYS, ...DLQI_FIELD_KEYS];

/** One visit's complete scores, from its field rows (key with section). */
export function severityFromRows(rows: { section: string; key: string; value: string }[]): {
  pasi: number | null;
  dlqi: number | null;
} {
  const f: Fields = {};
  for (const r of rows) f[`${r.section}.${r.key}`] = { value: r.value };
  return { pasi: pasiResult(f)?.total ?? null, dlqi: dlqiResult(f)?.total ?? null };
}

/** The patient summary: the newest complete score of each, and the one before. */
export interface SkinSeveritySummary {
  pasi: { value: number; previous: number | null; visitDate: string } | null;
  dlqi: { value: number; previous: number | null; visitDate: string } | null;
}

/** "PASI 8.4 (was 14.2) · DLQI 6 (moderate effect)". */
export function severitySummaryLine(s: SkinSeveritySummary): string | null {
  const parts = [
    s.pasi
      ? `PASI ${pasiText(s.pasi.value)}${s.pasi.previous === null ? '' : ` (was ${pasiText(s.pasi.previous)})`}`
      : null,
    s.dlqi
      ? `DLQI ${s.dlqi.value} (${dlqiBand(s.dlqi.value)}${s.dlqi.previous === null ? '' : `, was ${s.dlqi.previous}`})`
      : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}
