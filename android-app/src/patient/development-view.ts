import {
  ageSince,
  DEV_DOMAIN_LABEL,
  developmentLine,
  devRows,
  type DevelopmentEntry,
  type DevRow,
  type DevState,
} from '@swasthyaiq/shared';

/** DIG-121: what the Development card and the consult checklist show. States come from shared code. */

export interface DevelopmentCard {
  /** "Possible delay: language", "On track"; null when nothing is recorded or no date of birth. */
  line: string | null;
  delayed: DevRow[];
  attention: boolean;
}

export function developmentCard(
  child: { dateOfBirth: string | null },
  entries: DevelopmentEntry[],
  today: string,
): DevelopmentCard {
  if (!child.dateOfBirth) return { line: null, delayed: [], attention: false };
  const rows = devRows(child.dateOfBirth, entries, today);
  const delayed = rows.filter((r) => r.state === 'delay');
  return { line: developmentLine(rows), delayed, attention: delayed.length > 0 };
}

const STATE_TEXT: Record<DevState, string> = {
  achieved: 'Achieved',
  delay: 'Possible delay',
  'not-yet': 'Not yet',
  'not-assessed': 'Not assessed',
  upcoming: 'Coming up',
};

/** "Gross motor · usual 15 m, by 18 m · Possible delay"; amber only for a possible delay. */
export function devRowText(r: DevRow): { text: string; amber: boolean } {
  const m = r.milestone;
  const state =
    r.state === 'achieved' && r.achievedAt !== null ? `Achieved at ${r.achievedAt} m` : STATE_TEXT[r.state];
  return {
    text: `${DEV_DOMAIN_LABEL[m.domain]} · usual ${m.usual} m, by ${m.by} m · ${state}`,
    amber: r.state === 'delay',
  };
}

/** Completed months on the visit day; null without a date of birth. */
export const ageMonthsOn = (dob: string | null, date: string): number | null =>
  dob ? ageSince(dob, date).months : null;
