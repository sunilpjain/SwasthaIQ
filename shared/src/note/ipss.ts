import type { NoteField } from './fields';

/**
 * DIG-130: the International Prostate Symptom Score (IPSS, the AUA symptom index plus the quality
 * of life question), for urology. Seven questions over the last month, each 0–5, total 0–35, and
 * quality of life 0–6. Stored as ordinary consult fields ("ipss.q1" … "ipss.qol"), so they lock
 * with the signed visit. Scoring is fixed code with a test table, never AI.
 *
 * A dictated total ("IPSS 14") goes in "ipss.total" when the answers were not said one by one;
 * answering all seven questions always wins over it.
 */
export const IPSS_SECTION = 'ipss';

export const IPSS_QUESTIONS = [
  {
    key: 'ipss.q1',
    short: 'Incomplete emptying',
    text: 'Feeling the bladder is not empty after passing urine',
  },
  { key: 'ipss.q2', short: 'Frequency', text: 'Passing urine again within 2 hours' },
  { key: 'ipss.q3', short: 'Intermittency', text: 'Stream stops and starts' },
  { key: 'ipss.q4', short: 'Urgency', text: 'Hard to hold urine back' },
  { key: 'ipss.q5', short: 'Weak stream', text: 'Weak urinary stream' },
  { key: 'ipss.q6', short: 'Straining', text: 'Pushing or straining to begin' },
  { key: 'ipss.q7', short: 'Nocturia', text: 'Times up at night to pass urine' },
] as const;

export const IPSS_FIELD = {
  qol: 'ipss.qol',
  total: 'ipss.total',
} as const;

export const IPSS_FIELD_KEYS: string[] = [
  ...IPSS_QUESTIONS.map((q) => q.key),
  IPSS_FIELD.qol,
  IPSS_FIELD.total,
];

/** Answer labels, score = index. Questions 1–6 ask how often in the last month. */
export const IPSS_HOW_OFTEN = [
  'Not at all',
  'Less than 1 in 5 times',
  'Less than half the time',
  'About half the time',
  'More than half the time',
  'Almost always',
] as const;
export const IPSS_NOCTURIA = ['None', '1 time', '2 times', '3 times', '4 times', '5 or more'] as const;
export const IPSS_QOL = [
  'Delighted',
  'Pleased',
  'Mostly satisfied',
  'Mixed',
  'Mostly dissatisfied',
  'Unhappy',
  'Terrible',
] as const;

export type IpssSeverity = 'mild' | 'moderate' | 'severe';

/** Mild 0–7, moderate 8–19, severe 20–35. */
export function ipssSeverity(total: number): IpssSeverity {
  return total <= 7 ? 'mild' : total <= 19 ? 'moderate' : 'severe';
}

function whole(value: string | null | undefined, max: number): number | null {
  const m = /^\s*(\d{1,2})\s*$/.exec(value ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n <= max ? n : null;
}

/** One question's answer 0–5, else null. */
export const ipssAnswer = (value: string | null | undefined) => whole(value, 5);
/** Quality of life 0–6, else null. */
export const ipssQol = (value: string | null | undefined) => whole(value, 6);
/** A dictated total 0–35 ("14", "14/35"), else null. */
export function ipssTotal(value: string | null | undefined): number | null {
  return whole((value ?? '').replace(/\s*\/\s*35\s*$/, ''), 35);
}

export interface IpssResult {
  /** Null while only some questions are answered (and no dictated total). */
  total: number | null;
  severity: IpssSeverity | null;
  /** How many of the 7 questions have an answer. */
  answered: number;
  qol: number | null;
  /** True when the total came from "ipss.total", not the seven answers. */
  fromTotal: boolean;
}

type Fields = Record<string, Pick<NoteField, 'value'> | undefined>;

/** The score from the consult fields; null when nothing IPSS is recorded. */
export function ipssResult(fields: Fields): IpssResult | null {
  const answers = IPSS_QUESTIONS.map((q) => ipssAnswer(fields[q.key]?.value));
  const answered = answers.filter((a) => a !== null).length;
  const qol = ipssQol(fields[IPSS_FIELD.qol]?.value);
  const said = ipssTotal(fields[IPSS_FIELD.total]?.value);
  if (!answered && qol === null && said === null) return null;
  let total: number | null = null;
  let fromTotal = false;
  if (answered === IPSS_QUESTIONS.length) total = answers.reduce<number>((s, a) => s + (a ?? 0), 0);
  else if (!answered && said !== null) {
    total = said;
    fromTotal = true;
  }
  return { total, severity: total === null ? null : ipssSeverity(total), answered, qol, fromTotal };
}

/** The note and print line: "IPSS 14/35 (moderate), QoL 4", or "IPSS incomplete (5 of 7)". */
export function ipssLine(fields: Fields): string | null {
  const r = ipssResult(fields);
  if (!r) return null;
  const qol = r.qol === null ? '' : `, QoL ${r.qol}`;
  if (r.total === null) {
    return r.answered ? `IPSS incomplete (${r.answered} of 7)${qol}` : `IPSS QoL ${r.qol}`;
  }
  return `IPSS ${r.total}/35 (${r.severity})${qol}`;
}

/** The patient summary line: "IPSS 14 (moderate) · QoL 4 · was 21". */
export function ipssChangeLine(latest: number, qol: number | null, previous: number | null): string {
  return [
    `IPSS ${latest} (${ipssSeverity(latest)})`,
    qol === null ? null : `QoL ${qol}`,
    previous === null ? null : previous === latest ? 'same as last visit' : `was ${previous}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Totals for the trend and the summary card, from one visit's IPSS field rows (key without section). */
export function ipssFromRows(rows: { key: string; value: string }[]): IpssResult | null {
  const f: Fields = {};
  for (const r of rows) f[`${IPSS_SECTION}.${r.key}`] = { value: r.value };
  return ipssResult(f);
}
