/** Eyes are always OD / OS / OU in the doctor's view (DIG-52), never RE / LE / BE. */
export const EYE_SIDES = ['OD', 'OS', 'OU'] as const;
export type EyeSide = (typeof EYE_SIDES)[number];

/** DIG-124: left / right / both for limbs and joints, the body-side twin of OD / OS / OU. */
export const BODY_SIDES = ['left', 'right', 'both'] as const;
export type BodySide = (typeof BODY_SIDES)[number];

/**
 * DIG-124: one side control for every specialty that needs it. Eye records OD / OS / OU (DIG-52);
 * orthopaedics and pain record left / right / both. The same chips, line tags and print labels
 * serve both, so a new specialty picks a style in `shared/src/specialty.ts` instead of copying.
 */
export type SideStyle = 'eye' | 'body';

export const BODY_SIDE_LABEL: Record<BodySide, string> = { left: 'Left', right: 'Right', both: 'Both' };

/** The chips a style shows, as the doctor sees them. */
export const SIDE_TAGS: Record<SideStyle, readonly string[]> = {
  eye: EYE_SIDES,
  body: BODY_SIDES.map((s) => BODY_SIDE_LABEL[s]),
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lineRe = (tags: readonly string[]) => new RegExp(`^\\s*(${tags.map(escape).join('|')})\\s*:.*$`, 'gim');

/** Tags that already start a line ("OD: …", "Right: …"), as written in `tags`. */
export function taggedLines(text: string, tags: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(lineRe(tags))) {
    const hit = tags.find((t) => t.toLowerCase() === m[1]!.toLowerCase());
    if (hit) out.add(hit);
  }
  return out;
}

/** Starts a line for this tag ("Right: "), unless one is already there. */
export function addLineTag(text: string, tag: string, tags: readonly string[]): string {
  if (taggedLines(text, tags).has(tag)) return text;
  const t = text.replace(/\s+$/, '');
  return t ? `${t}\n${tag}: ` : `${tag}: `;
}

/**
 * Takes this tag off (a second tap on a selected side chip). A line with only the tag goes;
 * a line with words keeps them and loses just "Right: ", so nothing the doctor typed is lost.
 */
export function removeLineTag(text: string, tag: string, tags: readonly string[]): string {
  const re = new RegExp(`^\\s*(${tags.map(escape).join('|')})\\s*:\\s*(.*)$`, 'i');
  const lines = text.split('\n').flatMap((line) => {
    const m = re.exec(line);
    if (!m || m[1]!.toLowerCase() !== tag.toLowerCase()) return [line];
    const rest = m[2]!.trimEnd();
    return rest ? [rest] : [];
  });
  return lines.join('\n');
}

/** The end of the first line for this tag, for the cursor; null when there is none. */
export function tagLineEnd(text: string, tag: string, tags: readonly string[]): number | null {
  for (const m of text.matchAll(lineRe(tags))) {
    if (m[1]!.toLowerCase() === tag.toLowerCase()) return m.index + m[0].length;
  }
  return null;
}

/** "Right" for a body side; the eye label as it is. For tags on diagnoses and Rx lines. */
export function sideLabel(side: BodySide | EyeSide | null | undefined): string | null {
  if (!side) return null;
  return (BODY_SIDE_LABEL as Record<string, string>)[side] ?? side;
}
