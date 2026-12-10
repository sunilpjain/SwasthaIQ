/**
 * DIG-107: each doctor's own tap-to-add lists. The built-in options stay in the app (DIG-99); a
 * doctor's changes are stored as "hidden built-ins", "own options" and an order, so a new app
 * release can add built-in options without undoing what the doctor changed.
 */

export const PICK_LIST_IDS = [
  'complaints',
  'duration',
  'procedures',
  'family_social',
  'allergies',
  'general_exam',
  'pa_tenderness',
  'pa_findings',
  'rx_frequency',
  'rx_timing',
  'rx_duration',
] as const;
export type PickListId = (typeof PICK_LIST_IDS)[number];

export const PICK_LIST_LABEL: Record<PickListId, string> = {
  complaints: 'Complaints',
  duration: 'Duration',
  procedures: 'Past procedures',
  family_social: 'Family and social history',
  allergies: 'Allergies',
  general_exam: 'General examination',
  pa_tenderness: 'P/A tenderness',
  pa_findings: 'P/A findings',
  rx_frequency: 'Rx frequency',
  rx_timing: 'Rx timing',
  rx_duration: 'Rx duration',
};

/** Longest option a doctor can add. */
export const PICK_OPTION_MAX = 80;
/** Own options per list. */
export const PICK_OWN_MAX = 40;
/** Hidden built-ins and order entries per list (a guard against junk, well above any list). */
export const PICK_LIST_MAX = 120;

/** What a chip shows (label) and what a tap adds to the note (phrase). */
export interface PickOption {
  label: string;
  phrase: string;
}

/** One doctor's changes to one list. Empty arrays mean "as built". */
export interface PickListCustom {
  list: PickListId;
  /** Built-in options the doctor removed, by label. */
  hidden: string[];
  /** The doctor's own options (label = phrase). */
  added: string[];
  /** Labels in the doctor's order; anything not listed follows in its usual place. */
  order: string[];
  /** When the doctor made the change (the phone's clock); the newest change wins. */
  updatedAt: string;
}

/** PUT /me/pick-lists/:list body. */
export type PickListUpdate = Omit<PickListCustom, 'list'>;

const key = (s: string) => s.trim().toLowerCase();

/** The options a doctor sees: built-ins minus hidden, plus own options, in the doctor's order. */
export function effectivePickList(defaults: readonly PickOption[], c?: PickListCustom | null): PickOption[] {
  if (!c) return [...defaults];
  const hidden = new Set(c.hidden.map(key));
  const seen = new Set<string>();
  const visible: PickOption[] = [];
  for (const o of [
    ...defaults.filter((d) => !hidden.has(key(d.label))),
    ...c.added.map((a) => ({ label: a, phrase: a })),
  ]) {
    if (seen.has(key(o.label))) continue;
    seen.add(key(o.label));
    visible.push(o);
  }
  const rank = new Map(c.order.map((l, i) => [key(l), i]));
  const ordered = visible.filter((o) => rank.has(key(o.label)));
  ordered.sort((a, b) => rank.get(key(a.label))! - rank.get(key(b.label))!);
  return [...ordered, ...visible.filter((o) => !rank.has(key(o.label)))];
}

/** The doctor's edited list (in order) as a change against the built-ins. */
export function customFromList(
  list: PickListId,
  defaults: readonly PickOption[],
  edited: readonly PickOption[],
  updatedAt: string,
): PickListCustom {
  const kept = new Set(edited.map((o) => key(o.label)));
  const builtIn = new Set(defaults.map((d) => key(d.label)));
  return {
    list,
    hidden: defaults.filter((d) => !kept.has(key(d.label))).map((d) => d.label),
    added: edited.filter((o) => !builtIn.has(key(o.label))).map((o) => o.label),
    order: edited.map((o) => o.label),
    updatedAt,
  };
}

/** Plain strings as options (label = phrase). */
export function asOptions(list: readonly string[]): PickOption[] {
  return list.map((s) => ({ label: s, phrase: s }));
}

/** Why an option text can't be added, or null. Shared by the app and the API. */
export function pickOptionProblem(text: string, existing: readonly string[] = []): string | null {
  const t = text.trim();
  if (!t) return 'Type the option first';
  if (t.length > PICK_OPTION_MAX) return `At most ${PICK_OPTION_MAX} characters`;
  if (/[\r\n]/.test(t)) return 'One line only';
  if (existing.some((e) => key(e) === key(t))) return 'That option is already in the list';
  return null;
}
