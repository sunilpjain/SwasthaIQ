import { eyeKey, type Side } from './eye-fields';
import type { NoteField } from './fields';

/**
 * Glasses (spectacle) prescription for the eye doctor (DIG-105). Stored as consult-note fields in
 * the "glasses" section, so it autosaves, goes into edits after signing and locks when signed like
 * the rest of the note. Checks are deterministic and only warn.
 */

export const GLASSES_ROWS = [
  { key: 'dist_sph', label: 'Distance SPH', placeholder: '−1.00' },
  { key: 'dist_cyl', label: 'Distance CYL', placeholder: '−0.50' },
  { key: 'dist_axis', label: 'Distance AXIS', placeholder: '90' },
  { key: 'dist_va', label: 'Distance VA', placeholder: '6/6' },
  { key: 'add', label: 'ADD (near)', placeholder: '+2.00' },
  { key: 'near_va', label: 'Near VA', placeholder: 'N6' },
] as const;
export type GlassesRowKey = (typeof GLASSES_ROWS)[number]['key'];

export const GLASSES_FIELD = {
  pd: 'glasses.pd',
  lensType: 'glasses.lens_type',
  use: 'glasses.use',
  coatings: 'glasses.coatings',
  remarks: 'glasses.remarks',
  validFor: 'glasses.valid_for',
} as const;

/** "glasses.re_dist_sph" / "glasses.le_add": OD and OS like the eye exam keys. */
export function glassesKey(side: Side, key: GlassesRowKey): string {
  return eyeKey(side, key).replace(/^eye\./, 'glasses.');
}

export const LENS_TYPES = ['Single vision', 'Bifocal', 'Progressive'] as const;
export const GLASSES_USES = ['Distance', 'Near', 'Constant'] as const;
export const COATINGS = ['Anti-reflective', 'Blue-cut', 'Photochromic'] as const;
export const VALID_FOR = ['6 months', '1 year', '2 years'] as const;

const SIDES: Side[] = ['OD', 'OS'];

/** Every key of the glasses section, for summaries and "is anything filled". */
export const GLASSES_KEYS: string[] = [
  ...SIDES.flatMap((s) => GLASSES_ROWS.map((r) => glassesKey(s, r.key))),
  ...Object.values(GLASSES_FIELD),
];

const num = (s: string) => Number(s.replace(/[−–]/g, '-').replace(/^\+/, '').trim());

/** "+1.5" → "+1.50", "-0.5" → "−0.50" (true minus), "0" → "0.00"; other text unchanged. */
export function formatDiopter(s: string): string {
  const t = s.trim();
  if (!/^[+\-−–]?\d+(\.\d+)?$/.test(t)) return t;
  const n = num(t);
  if (n === 0) return '0.00';
  return `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}`;
}

/**
 * The vision card's refraction text, e.g. "−1.00 / −0.50 × 90", "+0.75 DS", "-2.25/-1.00x180",
 * as SPH, CYL and AXIS. Null when it can't be read.
 */
export function parseRefraction(text: string): { sph: string; cyl: string; axis: string } | null {
  const t = text.replace(/[−–]/g, '-').replace(/\s+/g, ' ').trim();
  const full =
    /^([+-]?\d+(?:\.\d+)?)\s*(?:DS)?\s*\/\s*([+-]?\d+(?:\.\d+)?)\s*(?:DC)?\s*[x×*@]\s*(\d{1,3})°?$/i.exec(t);
  if (full)
    return { sph: formatDiopter(full[1]!), cyl: formatDiopter(full[2]!), axis: String(Number(full[3])) };
  const sphOnly = /^([+-]?\d+(?:\.\d+)?)\s*(?:DS|D)?$/i.exec(t);
  if (sphOnly) return { sph: formatDiopter(sphOnly[1]!), cyl: '', axis: '' };
  if (/^plano$/i.test(t)) return { sph: '0.00', cyl: '', axis: '' };
  return null;
}

/**
 * Values to pre-fill from the vision card (refraction, Add, BCVA, near) where the glasses cells
 * are still empty. The doctor confirms or changes them.
 */
export function glassesPrefill(fields: Record<string, NoteField>): Record<string, string> {
  const out: Record<string, string> = {};
  const empty = (k: string) => !fields[k]?.value.trim();
  for (const side of SIDES) {
    const ref = parseRefraction(fields[eyeKey(side, 'refraction')]?.value ?? '');
    const set = (key: GlassesRowKey, value: string | undefined) => {
      const k = glassesKey(side, key);
      if (value && empty(k)) out[k] = value;
    };
    if (ref) {
      set('dist_sph', ref.sph);
      set('dist_cyl', ref.cyl);
      set('dist_axis', ref.axis);
    }
    const add = fields[eyeKey(side, 'add')]?.value.trim();
    set('add', add ? formatDiopter(add) : undefined);
    set('dist_va', fields[eyeKey(side, 'bcva')]?.value.trim());
    set('near_va', fields[eyeKey(side, 'near')]?.value.trim());
  }
  return out;
}

const quarterStep = (s: string) => Math.abs(Math.round(num(s) * 4) - num(s) * 4) < 1e-9;

/** Warnings only (never block): 0.25 D steps, AXIS 1–180 with a CYL, ADD +0.75 to +3.50. */
export function glassesWarnings(fields: Record<string, NoteField>): string[] {
  const out: string[] = [];
  const val = (k: string) => fields[k]?.value.trim() ?? '';
  for (const side of SIDES) {
    for (const key of ['dist_sph', 'dist_cyl'] as const) {
      const v = val(glassesKey(side, key));
      const label = key === 'dist_sph' ? 'SPH' : 'CYL';
      if (!v) continue;
      if (Number.isNaN(num(v))) out.push(`${side} ${label} is not a number.`);
      else if (!quarterStep(v)) out.push(`${side} ${label} ${v}: not in 0.25 D steps.`);
    }
    const cyl = val(glassesKey(side, 'dist_cyl'));
    const axis = val(glassesKey(side, 'dist_axis'));
    if (cyl && num(cyl) !== 0) {
      const a = Number(axis);
      if (!axis) out.push(`${side} has a CYL but no AXIS.`);
      else if (!Number.isInteger(a) || a < 1 || a > 180) out.push(`${side} AXIS ${axis}: should be 1–180.`);
    }
    const add = val(glassesKey(side, 'add'));
    if (add) {
      const a = num(add);
      if (Number.isNaN(a)) out.push(`${side} ADD is not a number.`);
      else if (a < 0.75 || a > 3.5) out.push(`${side} ADD ${add}: usually +0.75 to +3.50.`);
      else if (!quarterStep(add)) out.push(`${side} ADD ${add}: not in 0.25 D steps.`);
    }
  }
  const pd = val(GLASSES_FIELD.pd);
  if (pd && (Number.isNaN(Number(pd)) || Number(pd) < 45 || Number(pd) > 80)) {
    out.push(`PD ${pd} mm: usually 45–80 mm.`);
  }
  return out;
}

export function hasGlasses(fields: Record<string, NoteField>): boolean {
  return SIDES.some((s) => GLASSES_ROWS.some((r) => fields[glassesKey(s, r.key)]?.value.trim()));
}

/** The prescription as a table (OD / OS rows) plus detail lines, for the A4 and the optician page. */
export function glassesTable(fields: Record<string, NoteField>): {
  head: string[];
  rows: string[][];
  details: string[];
} | null {
  if (!hasGlasses(fields)) return null;
  const val = (k: string) => fields[k]?.value.trim() ?? '';
  const d = (k: string) => (val(k) ? formatDiopter(val(k)) : '—');
  const rows = SIDES.map((side) => [
    side,
    d(glassesKey(side, 'dist_sph')),
    d(glassesKey(side, 'dist_cyl')),
    val(glassesKey(side, 'dist_axis')) || '—',
    val(glassesKey(side, 'dist_va')) || '—',
    d(glassesKey(side, 'add')),
    val(glassesKey(side, 'near_va')) || '—',
  ]);
  const details = [
    val(GLASSES_FIELD.pd) ? `PD ${val(GLASSES_FIELD.pd)} mm` : null,
    val(GLASSES_FIELD.lensType) ? `Lens: ${val(GLASSES_FIELD.lensType)}` : null,
    val(GLASSES_FIELD.use) ? `Use: ${val(GLASSES_FIELD.use)}` : null,
    val(GLASSES_FIELD.coatings) ? `Coatings: ${val(GLASSES_FIELD.coatings)}` : null,
    val(GLASSES_FIELD.validFor) ? `Valid for ${val(GLASSES_FIELD.validFor)}` : null,
    val(GLASSES_FIELD.remarks) || null,
  ].filter(Boolean) as string[];
  return { head: ['Eye', 'SPH', 'CYL', 'AXIS', 'VA', 'ADD', 'Near VA'], rows, details };
}
