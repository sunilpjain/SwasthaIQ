import { gestation, type Pregnancy, type PregnancyState } from './pregnancy';

/**
 * DIG-126: which medicines need care in pregnancy and breastfeeding. Fixed data and code with test
 * tables, never AI; the warning never blocks, and signing past it records the rule id only.
 *
 * DRAFT for the gynaecologist to check (Sprint 5). Indicative, not a validated reference. Each
 * catalogue medicine names one rule (`Medicine.pregnancyRule`); topical eye medicines with little
 * absorption mostly map to "safe".
 */

export type SafetyLevel = 'safe' | 'caution' | 'avoid';

export interface PregnancyStep {
  /** From this completed week of pregnancy on (the first step is week 0). */
  fromWeek: number;
  level: SafetyLevel;
  /** After the rule's label: "avoid after 20 weeks of pregnancy". Empty for "safe". */
  text: string;
}

export interface PregnancyRule {
  /** Shown first: "NSAID", "Tetracycline". */
  label: string;
  /** Oldest week first. */
  pregnancy: PregnancyStep[];
  breastfeeding: { level: SafetyLevel; text: string };
}

const safe: PregnancyRule['breastfeeding'] = { level: 'safe', text: '' };
const whole = (level: SafetyLevel, text: string): PregnancyStep[] => [{ fromWeek: 0, level, text }];

export const PREGNANCY_RULES = {
  safe: { label: '', pregnancy: whole('safe', ''), breastfeeding: safe },
  nsaid: {
    label: 'NSAID',
    pregnancy: [
      { fromWeek: 0, level: 'caution', text: 'use only if needed in pregnancy; avoid after 20 weeks' },
      { fromWeek: 20, level: 'avoid', text: 'avoid after 20 weeks of pregnancy' },
    ],
    breastfeeding: safe,
  },
  'nsaid-eye': {
    label: 'NSAID eye drops',
    pregnancy: [
      { fromWeek: 0, level: 'safe', text: '' },
      { fromWeek: 28, level: 'caution', text: 'use with care in late pregnancy' },
    ],
    breastfeeding: safe,
  },
  tetracycline: {
    label: 'Tetracycline',
    pregnancy: whole('avoid', 'avoid in pregnancy (teeth and bone of the baby)'),
    breastfeeding: { level: 'caution', text: 'short courses only while breastfeeding' },
  },
  fluoroquinolone: {
    label: 'Fluoroquinolone',
    pregnancy: whole('avoid', 'avoid in pregnancy if another antibiotic will do'),
    breastfeeding: { level: 'caution', text: 'use with care while breastfeeding' },
  },
  nitroimidazole: {
    label: 'Nitroimidazole',
    pregnancy: [
      { fromWeek: 0, level: 'caution', text: 'use with care in the first trimester' },
      { fromWeek: 13, level: 'safe', text: '' },
    ],
    breastfeeding: { level: 'caution', text: 'use with care while breastfeeding' },
  },
  opioid: {
    label: 'Opioid',
    pregnancy: whole('caution', 'use only if needed in pregnancy; the baby can have withdrawal'),
    breastfeeding: { level: 'caution', text: 'can make the baby drowsy' },
  },
  'no-data': {
    label: 'Little safety data',
    pregnancy: whole('caution', 'use in pregnancy only if needed'),
    breastfeeding: { level: 'caution', text: 'use while breastfeeding only if needed' },
  },
  'first-trimester': {
    label: 'First trimester',
    pregnancy: [
      { fromWeek: 0, level: 'caution', text: 'use with care in the first trimester' },
      { fromWeek: 13, level: 'safe', text: '' },
    ],
    breastfeeding: safe,
  },
  antispasmodic: {
    label: 'Antispasmodic',
    pregnancy: whole('caution', 'use in pregnancy only if needed'),
    breastfeeding: { level: 'caution', text: 'can reduce milk; dicyclomine is unsuitable for young babies' },
  },
  acetazolamide: {
    label: 'Acetazolamide',
    pregnancy: [
      { fromWeek: 0, level: 'avoid', text: 'avoid in the first trimester' },
      { fromWeek: 13, level: 'caution', text: 'use in pregnancy only if needed' },
    ],
    breastfeeding: { level: 'caution', text: 'use with care while breastfeeding' },
  },
  'beta-blocker-eye': {
    label: 'Timolol eye drops',
    pregnancy: whole('caution', 'can slow the baby’s heart; use the lowest dose'),
    breastfeeding: { level: 'caution', text: 'watch the baby for a slow heart rate' },
  },
  prostaglandin: {
    label: 'Prostaglandin eye drops',
    pregnancy: whole('avoid', 'avoid in pregnancy'),
    breastfeeding: { level: 'caution', text: 'use with care while breastfeeding' },
  },
  brimonidine: {
    label: 'Brimonidine',
    pregnancy: whole('caution', 'use in pregnancy only if needed'),
    breastfeeding: { level: 'avoid', text: 'avoid while breastfeeding (breathing problems in babies)' },
  },
  // DIG-129: urology and dermatology.
  retinoid: {
    label: 'Oral retinoid',
    pregnancy: whole('avoid', 'avoid in pregnancy: causes birth defects; needs reliable contraception'),
    breastfeeding: { level: 'avoid', text: 'avoid while breastfeeding' },
  },
  'topical-retinoid': {
    label: 'Topical retinoid',
    pregnancy: whole('caution', 'better avoided in pregnancy'),
    breastfeeding: { level: 'caution', text: 'keep off the breast area' },
  },
  methotrexate: {
    label: 'Methotrexate',
    pregnancy: whole('avoid', 'avoid in pregnancy: causes miscarriage and birth defects'),
    breastfeeding: { level: 'avoid', text: 'avoid while breastfeeding' },
  },
  'five-ari': {
    label: '5-alpha-reductase inhibitor',
    pregnancy: whole('avoid', 'avoid in pregnancy; pregnant women should not handle broken tablets'),
    breastfeeding: { level: 'avoid', text: 'not for women who are breastfeeding' },
  },
  'azole-antifungal': {
    label: 'Oral azole antifungal',
    pregnancy: whole('caution', 'avoid long or high-dose courses in pregnancy'),
    breastfeeding: { level: 'caution', text: 'use with care while breastfeeding' },
  },
  nitrofurantoin: {
    label: 'Nitrofurantoin',
    pregnancy: [
      { fromWeek: 0, level: 'safe', text: '' },
      { fromWeek: 36, level: 'avoid', text: 'avoid near term (from 36 weeks)' },
    ],
    breastfeeding: { level: 'caution', text: 'avoid if the baby is under 1 month or has G6PD deficiency' },
  },
  // DIG-127: general medicine.
  'ace-arb': {
    label: 'ACE inhibitor / ARB',
    pregnancy: whole('avoid', 'avoid in pregnancy: harms the baby’s kidneys; switch before conceiving'),
    breastfeeding: { level: 'caution', text: 'enalapril is preferred while breastfeeding' },
  },
  statin: {
    label: 'Statin',
    pregnancy: whole('avoid', 'stop in pregnancy'),
    breastfeeding: { level: 'avoid', text: 'avoid while breastfeeding' },
  },
  warfarin: {
    label: 'Warfarin',
    pregnancy: whole('avoid', 'avoid in pregnancy (birth defects, bleeding); heparin is used instead'),
    breastfeeding: safe,
  },
} satisfies Record<string, PregnancyRule>;

export type PregnancyRuleId = keyof typeof PREGNANCY_RULES;
export const PREGNANCY_RULE_IDS = Object.keys(PREGNANCY_RULES) as PregnancyRuleId[];

/** What the check needs to know about the patient on the visit day. */
export type PregnancyContext = { state: 'pregnant'; weeks: number } | { state: 'breastfeeding' } | null;

/**
 * The level and warning text for a rule in this context; null when safe or neither pregnant nor
 * breastfeeding. The rule id for an override is "pregnancy:<rule>:<level>" or
 * "breastfeeding:<rule>:<level>".
 */
export function pregnancyRxWarning(
  ruleId: PregnancyRuleId,
  ctx: PregnancyContext,
): { rule: string; level: Exclude<SafetyLevel, 'safe'>; text: string } | null {
  if (!ctx) return null;
  const r: PregnancyRule = PREGNANCY_RULES[ruleId];
  if (ctx.state === 'breastfeeding') {
    const b = r.breastfeeding;
    if (b.level === 'safe') return null;
    return { rule: `breastfeeding:${ruleId}:${b.level}`, level: b.level, text: `${r.label}: ${b.text}` };
  }
  const step = [...r.pregnancy].reverse().find((s) => ctx.weeks >= s.fromWeek) ?? r.pregnancy[0]!;
  if (step.level === 'safe') return null;
  return { rule: `pregnancy:${ruleId}:${step.level}`, level: step.level, text: `${r.label}: ${step.text}` };
}

/** From the patient's status (PatientDetail.pregnancy) on the visit day. */
export function pregnancyContext(
  status: { state: PregnancyState; pregnancy: Pregnancy } | null,
  date: string,
): PregnancyContext {
  if (!status) return null;
  if (status.state === 'breastfeeding') return { state: 'breastfeeding' };
  return { state: 'pregnant', weeks: gestation(status.pregnancy, date)?.weeks ?? 0 };
}
