import { BODY_SITE_LABEL, BODY_SITES, PHOTO_SIDE_LABEL, PHOTO_SIDES } from '../labs/reports';
import type { BodySite, PhotoSide } from '../labs/reports';
import type { NoteField } from './fields';

/**
 * DIG-133: dermatology lesion descriptions, a few taps each. All lesions of a visit are one
 * consult field ("derm.lesions", locked once signed), one readable line per lesion:
 *
 *   Plaque, Scale · Erythematous · Symmetrical, Extensor · Arm · Both · 3 cm · itchy at night
 *
 * The chip words never repeat across groups, so each part reads back to its group without labels.
 * Body sites and sides are the photo story's lists (DIG-132): no genital or breast sites.
 */
export const LESIONS_FIELD = 'derm.lesions';

export const MORPHOLOGY = [
  'Macule',
  'Patch',
  'Papule',
  'Plaque',
  'Nodule',
  'Vesicle',
  'Bulla',
  'Pustule',
  'Wheal',
  'Erosion',
  'Ulcer',
  'Scale',
  'Crust',
  'Lichenification',
] as const;
export type Morphology = (typeof MORPHOLOGY)[number];

export const LESION_COLOURS = [
  'Skin-coloured',
  'Erythematous',
  'Hyperpigmented',
  'Hypopigmented',
  'Depigmented',
  'Violaceous',
  'Yellow',
] as const;
export type LesionColour = (typeof LESION_COLOURS)[number];

export const DISTRIBUTIONS = [
  'Localised',
  'Generalised',
  'Symmetrical',
  'Flexural',
  'Extensor',
  'Photo-exposed',
  'Dermatomal',
  'Follicular',
] as const;
export type Distribution = (typeof DISTRIBUTIONS)[number];

export interface Lesion {
  morphology: Morphology[];
  colour: LesionColour[];
  distribution: Distribution[];
  site: BodySite | null;
  side: PhotoSide | null;
  /** Size in cm as typed; may be empty. */
  size: string;
  note: string;
}

export const emptyLesion = (): Lesion => ({
  morphology: [],
  colour: [],
  distribution: [],
  site: null,
  side: null,
  size: '',
  note: '',
});

const same = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();
const inList = <T extends string>(list: readonly T[], word: string): T | undefined =>
  list.find((x) => same(word, x));
const SIZE = /^(\d{1,3}(?:\.\d{1,2})?)\s*cm$/i;
/** Free text can't carry the separators. */
const clean = (s: string) =>
  s
    .replace(/[·\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function lesionText(l: Lesion): string {
  const size = l.size.trim().replace(/\s*cm$/i, '');
  return [
    l.morphology.join(', '),
    l.colour.join(', '),
    l.distribution.join(', '),
    l.site ? BODY_SITE_LABEL[l.site] : '',
    l.side ? PHOTO_SIDE_LABEL[l.side] : '',
    size ? `${size} cm` : '',
    clean(l.note),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Reads one stored line; words it can't place go to the note. */
export function parseLesion(line: string): Lesion {
  const l = emptyLesion();
  const rest: string[] = [];
  for (const part of line
    .split('·')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const words = part
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
    const all = <T extends string>(list: readonly T[]) => {
      const hits = words.map((w) => inList(list, w));
      return hits.every((h) => h !== undefined) ? (hits as T[]) : null;
    };
    const morph = all(MORPHOLOGY);
    const colour = all(LESION_COLOURS);
    const dist = all(DISTRIBUTIONS);
    const site = BODY_SITES.find((s) => same(part, BODY_SITE_LABEL[s]) || same(part, s));
    const side = PHOTO_SIDES.find((s) => same(part, PHOTO_SIDE_LABEL[s]));
    const size = SIZE.exec(part);
    if (morph) l.morphology.push(...morph.filter((m) => !l.morphology.includes(m)));
    else if (colour) l.colour.push(...colour.filter((c) => !l.colour.includes(c)));
    else if (dist) l.distribution.push(...dist.filter((d) => !l.distribution.includes(d)));
    else if (site && !l.site) l.site = site;
    else if (side && !l.side) l.side = side;
    else if (size && !l.size) l.size = size[1]!;
    else rest.push(part);
  }
  l.note = rest.join('; ');
  return l;
}

export function parseLesions(value: string): Lesion[] {
  return value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(parseLesion);
}

export const lesionsValue = (lesions: Lesion[]) => lesions.map(lesionText).filter(Boolean).join('\n');

// ------------------------------------------------------------------- note and print wording

/** Primary lesions name the lesion; secondary changes describe it. */
const PLURAL: Partial<Record<Morphology, string>> = {
  Macule: 'macules',
  Patch: 'patches',
  Papule: 'papules',
  Plaque: 'plaques',
  Nodule: 'nodules',
  Vesicle: 'vesicles',
  Bulla: 'bullae',
  Pustule: 'pustules',
  Wheal: 'wheals',
  Erosion: 'erosions',
  Ulcer: 'ulcers',
};
const ADJECTIVE: Partial<Record<Morphology, string>> = {
  Scale: 'scaly',
  Crust: 'crusted',
  Lichenification: 'lichenified',
};
const SITE_PLURAL: Record<BodySite, string> = {
  scalp: 'scalp',
  face: 'face',
  neck: 'neck',
  chest: 'chest',
  back: 'back',
  abdomen: 'abdomen',
  arm: 'arms',
  forearm: 'forearms',
  hand: 'hands',
  thigh: 'thighs',
  leg: 'legs',
  foot: 'feet',
  nail: 'nails',
  other: 'other sites',
};

/** "both elbows", "left forearm", "midline back", "scalp". */
export function lesionSite(l: Pick<Lesion, 'site' | 'side'>): string | null {
  if (!l.site) return null;
  const one = BODY_SITE_LABEL[l.site].toLowerCase();
  if (l.side === 'both') return `both ${SITE_PLURAL[l.site]}`;
  if (l.side) return `${PHOTO_SIDE_LABEL[l.side].toLowerCase()} ${one}`;
  return one;
}

/** "Erythematous scaly plaques, symmetrical, extensor · both arms · 3 cm · itchy". */
export function lesionLine(l: Lesion): string | null {
  const nouns = l.morphology.flatMap((m) => (PLURAL[m] ? [PLURAL[m]] : []));
  const adjectives = l.morphology.flatMap((m) => (ADJECTIVE[m] ? [ADJECTIVE[m]] : []));
  const colour = l.colour.map((c) => c.toLowerCase());
  let what: string;
  if (nouns.length) what = [...colour, ...adjectives, nouns.join(' and ')].join(' ');
  else if (l.morphology.length) what = [...colour, l.morphology.join(', ').toLowerCase()].join(' ');
  else what = colour.length ? `${colour.join(' ')} lesions` : '';
  const desc = [what, ...l.distribution.map((d) => d.toLowerCase())].filter(Boolean).join(', ');
  const size = l.size.trim() ? `${l.size.trim().replace(/\s*cm$/i, '')} cm` : null;
  const line = [desc || null, lesionSite(l), size, clean(l.note) || null].filter(Boolean).join(' · ');
  return line ? line.charAt(0).toUpperCase() + line.slice(1) : null;
}

/** Note and print: one line per lesion. */
export function lesionLines(
  fields: Record<string, Pick<NoteField, 'value'> | undefined>,
): { text: string }[] {
  return parseLesions(fields[LESIONS_FIELD]?.value ?? '')
    .map(lesionLine)
    .filter((t): t is string => !!t)
    .map((text) => ({ text }));
}

/** A lesion the doctor should finish: no morphology, or no body site. */
export const lesionIncomplete = (l: Lesion) => !l.morphology.length || !l.site;
