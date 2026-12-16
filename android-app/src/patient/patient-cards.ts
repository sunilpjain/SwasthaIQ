import {
  gpla,
  ipssChangeLine,
  severitySummaryLine,
  urologyAttention,
  urologySummaryLine,
  painChangeLine,
  pregnancyBanner,
  recoveryLine,
  riskText,
  shortDate,
  type PatientDetail,
} from '@swasthyaiq/shared';
import type { CardInfo } from '../ui/accordion';
import { growthCard, growthLineText } from './growth-view';
import { immunisationCard } from './immunisation-view';
import { developmentCard } from './development-view';
import { labText } from './summary-view';

/** One-line summaries of the patient summary cards (DIG-103). */
export function patientCards(
  d: PatientDetail,
  medicineCount: number,
  lastVisit: string | null,
  /** Cards only some specialties see: pain (DIG-123), recovery (DIG-124). */
  show: {
    pain?: boolean;
    recovery?: boolean;
    pregnancy?: boolean;
    growth?: boolean;
    immunisation?: boolean;
    development?: boolean;
    ipss?: boolean;
    skinSeverity?: boolean;
    urology?: boolean;
  } = {},
  /** ISO date today (IST), for the weeks of pregnancy. */
  today = '',
): CardInfo[] {
  const open = d.conditions.filter((c) => c.status !== 'resolved');
  const flagged = d.latestLabs.filter((l) => l.flag);
  return [
    {
      id: 'conditions',
      summary: d.conditions.length
        ? `${open.length} current${open.length ? `: ${open.map((c) => c.name).join(', ')}` : ''}`
        : null,
      attention: false,
    },
    {
      id: 'medicines',
      summary: medicineCount ? `${medicineCount} medicine${medicineCount === 1 ? '' : 's'}` : null,
      attention: false,
    },
    { id: 'last-visit', summary: lastVisit, attention: false },
    ...(show.pregnancy ? [{ id: 'pregnancy', summary: pregnancySummary(d, today), attention: false }] : []),
    ...(show.recovery
      ? [
          {
            id: 'recovery',
            summary: d.recovery ? recoveryLine(d.recovery) : null,
            // Amber when a milestone is behind (fixed rule; warns only).
            attention: !!d.recovery?.milestones.some((m) => m.state === 'behind'),
          },
        ]
      : []),
    ...(show.growth ? [growthSummary(d)] : []),
    ...(show.immunisation ? [immunisationSummaryCard(d, today)] : []),
    ...(show.development ? [developmentSummaryCard(d, today)] : []),
    ...(show.pain
      ? [
          {
            id: 'pain',
            summary: d.pain ? painChangeLine(d.pain.score, d.pain.previous) : null,
            attention: false,
          },
        ]
      : []),
    ...(show.urology
      ? [{ id: 'urology', summary: urologySummaryLine(d.urology), attention: urologyAttention(d.urology) }]
      : []),
    ...(show.ipss
      ? [
          {
            id: 'ipss',
            summary: d.ipss ? ipssChangeLine(d.ipss.total, d.ipss.qol, d.ipss.previous) : null,
            // Amber when severe (20–35); warns only.
            attention: (d.ipss?.total ?? 0) >= 20,
          },
        ]
      : []),
    ...(show.skinSeverity
      ? [
          {
            id: 'severity',
            summary: d.skinSeverity ? severitySummaryLine(d.skinSeverity) : null,
            attention: false,
          },
        ]
      : []),
    {
      id: 'labs',
      summary: d.latestLabs.length
        ? [
            `${d.latestLabs.length} result${d.latestLabs.length === 1 ? '' : 's'}`,
            flagged.length ? `out of range: ${flagged.map(labText).join(', ')}` : null,
            d.pendingTests.length ? `${d.pendingTests.length} pending` : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : d.pendingTests.length
          ? `${d.pendingTests.length} pending`
          : null,
      attention: flagged.length > 0,
    },
  ];
}

/** DIG-119: the folded Growth card: the latest weight line, amber on a centile warning or a fall. */
function growthSummary(d: PatientDetail): CardInfo {
  const card = growthCard(d.growth, d.patient);
  const first = card.lines.find((l) => l.measure === 'weight') ?? card.lines[0];
  return {
    id: 'growth',
    summary: first ? growthLineText(first) : null,
    attention: card.falls.length > 0 || card.lines.some((l) => l.warn),
  };
}

/** DIG-121: "Possible delay: language" (amber) or "On track". */
function developmentSummaryCard(d: PatientDetail, today: string): CardInfo {
  const card = developmentCard(d.patient, d.development, today);
  return {
    id: 'development',
    summary: card.line ?? (d.patient.dateOfBirth ? 'Not assessed yet' : 'Add date of birth for milestones'),
    attention: card.attention,
  };
}

/** DIG-120: "2 overdue · next due 14 Jan 2027", amber when a dose is overdue. */
function immunisationSummaryCard(d: PatientDetail, today: string): CardInfo {
  const card = immunisationCard(d.patient, d.immunisations, today);
  return {
    id: 'immunisation',
    summary: card.line ?? (d.patient.dateOfBirth ? null : 'Add date of birth for the schedule'),
    attention: card.attention,
  };
}

/** DIG-125: "Pregnant · 24 w 3 d · EDD 12 Mar 2027 · G2 P1 L1 A0 · Anaemia" (gynaecology card). */
export function pregnancySummary(d: PatientDetail, today: string): string | null {
  if (!d.pregnancy) return null;
  const p = d.pregnancy.pregnancy;
  if (d.pregnancy.state === 'breastfeeding') {
    return `Breastfeeding · delivered ${shortDate(p.endedOn!, true)} · until ${shortDate(p.breastfeedingUntil!, true)}`;
  }
  return [pregnancyBanner(d.pregnancy, today), `EDD ${shortDate(p.edd, true)}`, gpla(p), riskText(p)]
    .filter(Boolean)
    .join(' · ');
}
