import { ageSince } from '../age';

/**
 * DIG-121: developmental milestones for paediatrics, birth to 5 years, as data.
 *
 * `usual` (months): the age most children reach it, as taught in "Developmental Milestones",
 * Dr Roosy Aulakh, Dept of Pediatrics, GMCH Chandigarh (gmch.gov.in, 2014; checked 14 Dec 2026).
 * `by` (months): the age by which it should be reached. These are a DRAFT from commonly taught
 * red-flag ages, not copied from one source: the paediatrician must check them before use.
 */
export const DEVELOPMENT_SOURCE =
  'Usual ages: GMCH Chandigarh, Developmental Milestones (Aulakh). "Should be reached by" ages: draft, to be checked by the paediatrician.';

export const DEV_DOMAINS = ['gross-motor', 'fine-motor', 'language', 'social'] as const;
export type DevDomain = (typeof DEV_DOMAINS)[number];

export const DEV_DOMAIN_LABEL: Record<DevDomain, string> = {
  'gross-motor': 'Gross motor',
  'fine-motor': 'Fine motor',
  language: 'Language',
  social: 'Social / personal',
};

export interface DevMilestone {
  /** Also the consult field key: section "development". Letters, digits and underscores. */
  id: string;
  domain: DevDomain;
  label: string;
  /** Usual age, months. */
  usual: number;
  /** Should be reached by, months (draft). */
  by: number;
}

const m = (domain: DevDomain, id: string, label: string, usual: number, by: number): DevMilestone => ({
  id,
  domain,
  label,
  usual,
  by,
});

export const DEV_MILESTONES: readonly DevMilestone[] = [
  m('gross-motor', 'gm_neck', 'Holds neck', 3, 4),
  m('gross-motor', 'gm_roll', 'Rolls over', 5, 7),
  m('gross-motor', 'gm_sit', 'Sits without support', 8, 9),
  m('gross-motor', 'gm_stand_support', 'Stands with support', 9, 12),
  m('gross-motor', 'gm_walk', 'Walks alone', 15, 18),
  m('gross-motor', 'gm_run', 'Runs', 18, 24),
  m('gross-motor', 'gm_jump', 'Jumps', 24, 30),
  m('gross-motor', 'gm_stairs', 'Walks upstairs with alternate feet', 36, 42),
  m('gross-motor', 'gm_hop', 'Hops on one foot', 48, 60),

  m('fine-motor', 'fm_reach', 'Reaches for objects with both hands', 4, 6),
  m('fine-motor', 'fm_transfer', 'Transfers objects hand to hand', 6, 9),
  m('fine-motor', 'fm_pincer', 'Mature pincer grasp', 12, 15),
  m('fine-motor', 'fm_scribble', 'Scribbles', 18, 24),
  m('fine-motor', 'fm_tower6', 'Tower of 6 blocks', 24, 30),
  m('fine-motor', 'fm_circle', 'Copies a circle', 36, 48),
  m('fine-motor', 'fm_cross', 'Copies a cross', 48, 60),
  m('fine-motor', 'fm_triangle', 'Copies a triangle', 60, 72),

  m('language', 'ln_coo', 'Coos', 3, 6),
  m('language', 'ln_laugh', 'Laughs aloud', 4, 6),
  m('language', 'ln_mono', 'Monosyllables (ba, da, pa)', 6, 9),
  m('language', 'ln_bisyl', 'Bisyllables (mama, baba)', 9, 12),
  m('language', 'ln_words', '1–2 words with meaning', 12, 16),
  m('language', 'ln_vocab', '8–10 words', 18, 24),
  m('language', 'ln_sentence', '2–3 word sentences', 24, 30),
  m('language', 'ln_questions', 'Asks questions', 36, 48),
  m('language', 'ln_story', 'Tells a story', 48, 60),

  m('social', 'sp_smile', 'Social smile', 2, 3),
  m('social', 'sp_mother', 'Recognises mother', 3, 6),
  m('social', 'sp_stranger', 'Stranger anxiety', 6, 12),
  m('social', 'sp_byebye', 'Waves bye-bye', 9, 12),
  m('social', 'sp_called', 'Comes when called', 12, 15),
  m('social', 'sp_copies', 'Copies parents in tasks', 18, 24),
  m('social', 'sp_toilet_ask', 'Asks for food or toilet', 24, 36),
  m('social', 'sp_shares', 'Shares toys; knows own name and gender', 36, 48),
  m('social', 'sp_group', 'Plays with others in a group', 48, 60),
];

const BY_ID = new Map(DEV_MILESTONES.map((x) => [x.id, x]));
export const devMilestone = (id: string): DevMilestone | null => BY_ID.get(id) ?? null;

export const DEVELOPMENT_SECTION = 'development';
/** "development.gm_walk" */
export const devField = (id: string) => `${DEVELOPMENT_SECTION}.${id}`;

/**
 * A milestone's value in a note: "yes" or "yes:14" (achieved, at 14 months), or "no" (not yet).
 * Empty or absent means not assessed at that visit.
 */
export type DevMark = { achieved: true; ageMonths: number | null } | { achieved: false };

export function parseDevMark(value: string): DevMark | null {
  const v = value.trim().toLowerCase();
  if (v === 'no') return { achieved: false };
  const yes = /^yes(?::(\d{1,3}))?$/.exec(v);
  if (!yes) return null;
  return { achieved: true, ageMonths: yes[1] === undefined ? null : Number(yes[1]) };
}

export const devMarkValue = (mark: DevMark): string =>
  mark.achieved ? (mark.ageMonths === null ? 'yes' : `yes:${mark.ageMonths}`) : 'no';

/** GET /patients/:id → development: milestone marks from signed visits, oldest first. */
export interface DevelopmentEntry {
  milestoneId: string;
  value: string;
  visitDate: string;
}

/**
 * achieved: on a signed visit. delay: marked not yet and the child is at or past its "by" age
 * (amber; warns only). not-yet: marked not yet, still within its range. not-assessed: never marked,
 * and the usual age has come. upcoming: before its usual age.
 */
export type DevState = 'achieved' | 'delay' | 'not-yet' | 'not-assessed' | 'upcoming';

export interface DevRow {
  milestone: DevMilestone;
  state: DevState;
  /** Age achieved, in months, when known. */
  achievedAt: number | null;
}

/** Fixed rule with a test table. `mark` is the child's standing mark for this milestone. */
export function devState(m: DevMilestone, ageMonths: number, mark: DevMark | null): DevState {
  if (mark?.achieved) return 'achieved';
  if (mark && ageMonths >= m.by) return 'delay';
  if (ageMonths < m.usual) return 'upcoming';
  return mark ? 'not-yet' : 'not-assessed';
}

/**
 * The child's standing mark for each milestone: the first visit that marked it achieved (with the
 * age given, or the age on that visit), else the latest "not yet". Achieved stays with the child.
 */
export function standingMarks(dob: string, entries: DevelopmentEntry[]): Map<string, DevMark> {
  const out = new Map<string, DevMark>();
  const sorted = [...entries].sort((a, b) => a.visitDate.localeCompare(b.visitDate));
  for (const e of sorted) {
    const mark = parseDevMark(e.value);
    if (!mark || !BY_ID.has(e.milestoneId)) continue;
    const prev = out.get(e.milestoneId);
    if (prev?.achieved) continue;
    out.set(
      e.milestoneId,
      mark.achieved
        ? { achieved: true, ageMonths: mark.ageMonths ?? ageSince(dob, e.visitDate).months }
        : mark,
    );
  }
  return out;
}

export function devRows(dob: string, entries: DevelopmentEntry[], today: string): DevRow[] {
  const age = ageSince(dob, today).months;
  const marks = standingMarks(dob, entries);
  return DEV_MILESTONES.map((milestone) => {
    const mark = marks.get(milestone.id) ?? null;
    return {
      milestone,
      state: devState(milestone, age, mark),
      achievedAt: mark?.achieved ? mark.ageMonths : null,
    };
  });
}

/**
 * The milestones to ask about at a visit: not achieved yet, usual age within 2 months from now,
 * and either within the last year of their range or already marked not yet. Older unmarked ones
 * stay behind "Show earlier".
 */
export function devChecklist(rows: DevRow[], ageMonths: number, all = false): DevRow[] {
  return rows.filter(
    (r) =>
      r.state !== 'achieved' &&
      r.milestone.usual <= ageMonths + 2 &&
      (all || r.state === 'delay' || r.state === 'not-yet' || r.milestone.by >= ageMonths - 12),
  );
}

/** "Possible delay: language, fine motor", "On track", or null when nothing is recorded yet. */
export function developmentLine(rows: DevRow[]): string | null {
  const delayed = DEV_DOMAINS.filter((d) =>
    rows.some((r) => r.milestone.domain === d && r.state === 'delay'),
  );
  if (delayed.length) {
    return `Possible delay: ${delayed.map((d) => DEV_DOMAIN_LABEL[d].toLowerCase()).join(', ')}`;
  }
  return rows.some((r) => r.state === 'achieved' || r.state === 'not-yet') ? 'On track' : null;
}

/** For the note and print: "Achieved: Walks alone (14 m), Runs" and "Not yet: Jumps". */
export function developmentNoteLines(values: Record<string, string>): string[] {
  const achieved: string[] = [];
  const notYet: string[] = [];
  for (const ms of DEV_MILESTONES) {
    const mark = parseDevMark(values[ms.id] ?? '');
    if (!mark) continue;
    if (mark.achieved)
      achieved.push(mark.ageMonths === null ? ms.label : `${ms.label} (${mark.ageMonths} m)`);
    else notYet.push(ms.label);
  }
  return [
    ...(achieved.length ? [`Achieved: ${achieved.join(', ')}`] : []),
    ...(notYet.length ? [`Not yet: ${notYet.join(', ')}`] : []),
  ];
}
