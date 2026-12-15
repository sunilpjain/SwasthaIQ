import type { NoteField } from './fields';

/**
 * DIG-131: urology findings recorded at a visit: prostate on DRE, uroflowmetry and stones. Stored
 * as ordinary consult fields under "uro.*", so they lock with the signed visit. PSA is not typed
 * here: it comes from the uploaded lab reports (code PSA, DIG-66).
 *
 * Range checks are fixed code and only warn (amber); they never block.
 */
export const URO_SECTION = 'uro';

export const URO_FIELD = {
  prostateSize: 'uro.prostate_size',
  consistency: 'uro.prostate_consistency',
  nodule: 'uro.prostate_nodule',
  medianSulcus: 'uro.median_sulcus',
  qmax: 'uro.qmax',
  voided: 'uro.voided_volume',
  pvr: 'uro.pvr',
  stones: 'uro.stones',
} as const;

export const URO_FIELD_KEYS: string[] = Object.values(URO_FIELD);

export const PROSTATE_CONSISTENCY = ['Soft', 'Firm', 'Hard'] as const;
export const PROSTATE_NODULE = ['No', 'Yes'] as const;
export const MEDIAN_SULCUS = ['Felt', 'Obliterated'] as const;

export const STONE_SIDES = ['Left', 'Right', 'Both'] as const;
export const STONE_LOCATIONS = [
  'Kidney',
  'Upper ureter',
  'Middle ureter',
  'Lower ureter',
  'Bladder',
] as const;

/** The numeric findings: label, unit and the range outside which the value shows amber. */
export const URO_NUMBERS: Record<
  'prostateSize' | 'qmax' | 'voided' | 'pvr',
  { key: string; label: string; unit: string; min: number; max: number }
> = {
  prostateSize: { key: URO_FIELD.prostateSize, label: 'Prostate size', unit: 'g', min: 5, max: 300 },
  qmax: { key: URO_FIELD.qmax, label: 'Qmax', unit: 'ml/s', min: 0, max: 60 },
  voided: { key: URO_FIELD.voided, label: 'Voided volume', unit: 'ml', min: 0, max: 1000 },
  pvr: { key: URO_FIELD.pvr, label: 'PVR', unit: 'ml', min: 0, max: 1500 },
};
export const STONE_SIZE_RANGE = { min: 1, max: 100 } as const;

/** A plain number ("9", "9.5", "120 ml"), else null. */
export function uroNumber(value: string | null | undefined): number | null {
  const m = /^\s*(\d{1,4}(?:\.\d{1,2})?)\s*(?:g|gm|grams?|ml\/s|ml|cc|mm)?\s*$/i.exec(value ?? '');
  return m ? Number(m[1]) : null;
}

/** "Qmax 0–60 ml/s" when the value is not a number in range; null when fine or empty. Warns only. */
export function uroWarning(key: string, value: string): string | null {
  if (!value.trim()) return null;
  const spec = Object.values(URO_NUMBERS).find((s) => s.key === key);
  if (!spec) return null;
  const n = uroNumber(value);
  return n === null || n < spec.min || n > spec.max
    ? `${spec.label} ${spec.min}–${spec.max} ${spec.unit}`
    : null;
}

export interface Stone {
  side: (typeof STONE_SIDES)[number] | null;
  location: (typeof STONE_LOCATIONS)[number] | null;
  /** Size in mm as typed; may be empty. */
  size: string;
}

/** One stone per line: "Right · Lower ureter · 6 mm". */
export function stoneText(s: Stone): string {
  return [s.side, s.location, s.size.trim() ? `${uroNumber(s.size) ?? s.size.trim()} mm` : null]
    .filter(Boolean)
    .join(' · ');
}

export function parseStones(value: string): Stone[] {
  return value
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('·').map((p) => p.trim());
      const side = STONE_SIDES.find((x) => parts.includes(x)) ?? null;
      const location = STONE_LOCATIONS.find((x) => parts.includes(x)) ?? null;
      const size = parts.find((p) => /\d/.test(p))?.replace(/\s*mm$/i, '') ?? '';
      return { side, location, size };
    });
}

export const stonesValue = (stones: Stone[]) => stones.map(stoneText).filter(Boolean).join('\n');

/** "Stone 1–100 mm" for any stone whose size is not a number in range. Warns only. */
export function stoneWarning(s: Stone): string | null {
  if (!s.size.trim()) return null;
  const n = uroNumber(s.size);
  return n === null || n < STONE_SIZE_RANGE.min || n > STONE_SIZE_RANGE.max
    ? `Stone ${STONE_SIZE_RANGE.min}–${STONE_SIZE_RANGE.max} mm`
    : null;
}

const LOCATION_WORD: Record<(typeof STONE_LOCATIONS)[number], string> = {
  Kidney: 'renal',
  'Upper ureter': 'upper ureteric',
  'Middle ureter': 'mid ureteric',
  'Lower ureter': 'lower ureteric',
  Bladder: 'bladder',
};

/** "Right lower ureteric stone 6 mm", "Bilateral renal stones 4 mm". */
export function stonePhrase(s: Stone): string {
  const side = s.side === 'Both' ? 'Bilateral' : s.side;
  const where = s.location ? LOCATION_WORD[s.location] : null;
  const noun = s.side === 'Both' ? 'stones' : 'stone';
  const size = uroNumber(s.size);
  const text = [side, where, noun, size === null ? null : `${size} mm`].filter(Boolean).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Fields = Record<string, Pick<NoteField, 'value'> | undefined>;

/** Note and print lines; empty when nothing urology was recorded. */
export function urologyLines(fields: Fields): { text: string }[] {
  const v = (k: string) => fields[k]?.value.trim() ?? '';
  const num = (k: keyof typeof URO_NUMBERS) => {
    const s = URO_NUMBERS[k];
    const raw = v(s.key);
    return raw ? `${s.label} ${uroNumber(raw) ?? raw} ${s.unit}` : null;
  };
  const prostate = [
    num('prostateSize')?.replace('Prostate size ', ''),
    v(URO_FIELD.consistency) ? v(URO_FIELD.consistency).toLowerCase() : null,
    v(URO_FIELD.nodule) === 'Yes' ? 'nodule felt' : v(URO_FIELD.nodule) === 'No' ? 'no nodule' : null,
    v(URO_FIELD.medianSulcus) ? `median sulcus ${v(URO_FIELD.medianSulcus).toLowerCase()}` : null,
  ].filter(Boolean);
  const flow = [num('qmax'), num('voided'), num('pvr')].filter(Boolean);
  const stones = parseStones(v(URO_FIELD.stones)).map(stonePhrase);
  return [
    prostate.length ? `Prostate (DRE): ${prostate.join(', ')}` : null,
    flow.length ? `Uroflowmetry: ${flow.join(', ')}` : null,
    ...stones,
  ]
    .filter((t): t is string => !!t)
    .map((text) => ({ text }));
}

/** DIG-131: the patient summary's Urology card. */
export interface UrologySummary {
  /** Latest PSA from a confirmed lab report, and the one before it. */
  psa: { value: number; date: string; previous: number | null } | null;
  qmax: { value: number; date: string } | null;
  pvr: { value: number; date: string } | null;
  /** Stones recorded at the latest signed visit that recorded any. */
  stones: { lines: string[]; date: string } | null;
}

/** "PSA 4.2 (was 3.1) · Qmax 9 ml/s · PVR 120 ml · Right lower ureteric stone 6 mm"; null when empty. */
export function urologySummaryLine(u: UrologySummary | null): string | null {
  if (!u) return null;
  const parts = [
    u.psa ? `PSA ${u.psa.value}${u.psa.previous === null ? '' : ` (was ${u.psa.previous})`}` : null,
    u.qmax ? `Qmax ${u.qmax.value} ml/s` : null,
    u.pvr ? `PVR ${u.pvr.value} ml` : null,
    ...(u.stones?.lines ?? []).map((l) => stonePhrase(parseStones(l)[0]!)),
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/**
 * Amber on the summary card (warns only): PSA above 4 ng/mL, Qmax below 10 ml/s, PVR above 100 ml.
 * DRAFT thresholds for the urologist to confirm.
 */
export function urologyAttention(u: UrologySummary | null): boolean {
  if (!u) return false;
  return (u.psa?.value ?? 0) > 4 || (u.qmax !== null && u.qmax.value < 10) || (u.pvr?.value ?? 0) > 100;
}
