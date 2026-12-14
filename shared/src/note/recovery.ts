import { BODY_SIDE_LABEL, type BodySide } from './body-side';

/**
 * DIG-124: recovery after surgery or injury (orthopaedics). A plan is started from a template and
 * belongs to the patient; what is reached at each visit is stored as ordinary consult fields
 * ("recovery.ms_tkr_walker" = the date), so it is read-only once the visit is signed.
 *
 * The templates are DRAFTS for the orthopaedic surgeon to check (Sprint 5). Milestone ids are
 * unique across templates, so a printed note can name a milestone without the plan.
 */
export interface RecoveryMilestone {
  id: string;
  label: string;
  /** Expected by the end of this week after the operation or injury. */
  week: number;
}

export const RECOVERY_TEMPLATE_IDS = ['tkr', 'thr', 'acl', 'fracture', 'other'] as const;
export type RecoveryTemplateId = (typeof RECOVERY_TEMPLATE_IDS)[number];

export interface RecoveryTemplate {
  label: string;
  /** In the plan title: "Right TKR". */
  short: string;
  milestones: RecoveryMilestone[];
}

export const RECOVERY_TEMPLATES: Record<RecoveryTemplateId, RecoveryTemplate> = {
  tkr: {
    label: 'Knee replacement',
    short: 'TKR',
    milestones: [
      { id: 'tkr_walker', label: 'Walking with walker', week: 1 },
      { id: 'tkr_stairs', label: 'Stairs with support', week: 2 },
      { id: 'tkr_stick', label: 'Walking with stick', week: 4 },
      { id: 'tkr_rom90', label: 'Knee bend 0–90°', week: 6 },
      { id: 'tkr_fwb', label: 'Full weight-bearing, no support', week: 6 },
      { id: 'tkr_work', label: 'Back to work or normal activity', week: 12 },
    ],
  },
  thr: {
    label: 'Hip replacement',
    short: 'THR',
    milestones: [
      { id: 'thr_walker', label: 'Walking with walker', week: 1 },
      { id: 'thr_stick', label: 'Walking with stick', week: 4 },
      { id: 'thr_fwb', label: 'Full weight-bearing, no support', week: 6 },
      { id: 'thr_drive', label: 'Driving', week: 8 },
      { id: 'thr_work', label: 'Back to work or normal activity', week: 12 },
    ],
  },
  acl: {
    label: 'ACL repair',
    short: 'ACL repair',
    milestones: [
      { id: 'acl_extension', label: 'Full knee straightening', week: 2 },
      { id: 'acl_rom90', label: 'Knee bend 0–90°', week: 4 },
      { id: 'acl_no_crutches', label: 'Walking without crutches', week: 6 },
      { id: 'acl_jog', label: 'Jogging', week: 16 },
      { id: 'acl_sport', label: 'Back to sport', week: 36 },
    ],
  },
  fracture: {
    label: 'Fracture (cast or fixation)',
    short: 'fracture',
    milestones: [
      { id: 'fx_pwb', label: 'Partial weight-bearing', week: 6 },
      { id: 'fx_cast_off', label: 'Cast or splint off', week: 6 },
      { id: 'fx_union', label: 'Healing seen on X-ray', week: 12 },
      { id: 'fx_fwb', label: 'Full weight-bearing', week: 12 },
      { id: 'fx_work', label: 'Back to work or normal activity', week: 16 },
    ],
  },
  other: {
    label: 'Other',
    short: 'injury',
    milestones: [
      { id: 'other_fwb', label: 'Full weight-bearing', week: 6 },
      { id: 'other_work', label: 'Back to work or normal activity', week: 12 },
    ],
  },
};

export const WEIGHT_BEARING = ['None', 'Partial', 'Full'] as const;

export const RECOVERY_FIELD = {
  /** The plan this visit's recovery fields belong to (its id). */
  plan: 'recovery.plan',
  /** Range of movement in degrees, e.g. "0–80". */
  rom: 'recovery.rom',
  weightBearing: 'recovery.weight_bearing',
} as const;

/** "recovery.ms_tkr_walker": the date the milestone was reached, set at that visit. */
export const milestoneField = (id: string) => `recovery.ms_${id}`;

/** The milestone a field key is for ("ms_tkr_walker" → its template entry), or null. */
export function milestoneFor(key: string): RecoveryMilestone | null {
  const id = /^ms_(.+)$/.exec(key)?.[1];
  if (!id) return null;
  for (const t of Object.values(RECOVERY_TEMPLATES)) {
    const m = t.milestones.find((x) => x.id === id);
    if (m) return m;
  }
  return null;
}

export interface RecoveryPlan {
  id: string;
  patientId: string;
  doctorId: string;
  template: RecoveryTemplateId;
  /** "Right TKR"; typed by the doctor for "Other". */
  title: string;
  side: BodySide | null;
  /** ISO date of the operation or injury. */
  startDate: string;
  /** Copied from the template when the plan starts, so a later template change leaves it as it was. */
  milestones: RecoveryMilestone[];
  closedOn: string | null;
}

/** Body of POST /patients/:id/recovery-plans. */
export interface RecoveryPlanInput {
  template: RecoveryTemplateId;
  side?: BodySide | null;
  /** ISO date, not in the future. */
  startDate: string;
  /** Needed for "Other"; otherwise built from the side and template ("Right TKR"). */
  title?: string;
}

export function planTitle(template: RecoveryTemplateId, side: BodySide | null, title?: string): string {
  const typed = title?.trim();
  if (typed) return typed;
  const short = RECOVERY_TEMPLATES[template].short;
  return side ? `${BODY_SIDE_LABEL[side]} ${short}` : short.charAt(0).toUpperCase() + short.slice(1);
}

/**
 * reached: on a signed visit. behind: past its week and not reached (amber; warns only).
 * upcoming: not reached and not yet due.
 */
export type MilestoneState = 'reached' | 'behind' | 'upcoming';

export interface MilestoneProgress extends RecoveryMilestone {
  /** ISO date the milestone is expected by: the start date plus its weeks. */
  due: string;
  reachedOn: string | null;
  state: MilestoneState;
}

/** GET /patients/:id → recovery: the open plan and where the patient is against it. */
export interface RecoveryProgress {
  plan: RecoveryPlan;
  /** Week after the operation or injury: days 0–6 are week 1. */
  week: number;
  milestones: MilestoneProgress[];
  /** Milestones that are not behind. */
  onTime: number;
  /** From the latest signed visit that recorded them. */
  rom: string | null;
  weightBearing: string | null;
}

const DAY = 86_400_000;
const isoDays = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;
const addDays = (iso: string, days: number) =>
  new Date((isoDays(iso) + days) * DAY).toISOString().slice(0, 10);

export function weekAfter(startDate: string, today: string): number {
  return Math.max(1, Math.floor((isoDays(today) - isoDays(startDate)) / 7) + 1);
}

/** Fixed rule (test table): behind once the day after `due` comes with no reached date. */
export function milestoneState(due: string, reachedOn: string | null, today: string): MilestoneState {
  if (reachedOn) return 'reached';
  return today > due ? 'behind' : 'upcoming';
}

export function recoveryProgress(
  plan: RecoveryPlan,
  /** Milestone id → the date it was reached (earliest signed visit). */
  reached: Record<string, string>,
  latest: { rom: string | null; weightBearing: string | null },
  today: string,
): RecoveryProgress {
  const milestones = plan.milestones.map((m) => {
    const due = addDays(plan.startDate, m.week * 7);
    const reachedOn = reached[m.id] ?? null;
    return { ...m, due, reachedOn, state: milestoneState(due, reachedOn, today) };
  });
  return {
    plan,
    week: weekAfter(plan.startDate, today),
    milestones,
    onTime: milestones.filter((m) => m.state !== 'behind').length,
    rom: latest.rom,
    weightBearing: latest.weightBearing,
  };
}

/** "Week 4 after right TKR · 3 of 5 on time · ROM 0–80°" */
export function recoveryLine(p: RecoveryProgress): string {
  const title = p.plan.title.charAt(0).toLowerCase() + p.plan.title.slice(1);
  return [
    `Week ${p.week} after ${title}`,
    p.milestones.length ? `${p.onTime} of ${p.milestones.length} on time` : null,
    p.rom ? `ROM ${p.rom}°` : null,
    p.weightBearing ? `${p.weightBearing} weight-bearing` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "e.g. 0–90" when range of movement isn't two angles 0–180, the first smaller. Warns only. */
export function romWarning(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  const m = /^(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\s*°?$/.exec(v);
  if (!m) return 'Use two angles, e.g. 0–90';
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a < b && b <= 180 ? null : 'Check this range';
}

/** "0-80" or "0 to 80" → "0–80", so the summary and trend read the same. */
export function tidyRom(value: string): string {
  const m = /^\s*(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})\s*°?\s*$/.exec(value);
  return m ? `${m[1]}–${m[2]}` : value.trim();
}
