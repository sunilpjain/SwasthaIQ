import { painChangeLine, recoveryLine, type PatientDetail } from '@swasthyaiq/shared';
import type { CardInfo } from '../ui/accordion';
import { labText } from './summary-view';

/** One-line summaries of the patient summary cards (DIG-103). */
export function patientCards(
  d: PatientDetail,
  medicineCount: number,
  lastVisit: string | null,
  /** Cards only some specialties see: pain (DIG-123), recovery (DIG-124). */
  show: { pain?: boolean; recovery?: boolean } = {},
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
    ...(show.pain
      ? [
          {
            id: 'pain',
            summary: d.pain ? painChangeLine(d.pain.score, d.pain.previous) : null,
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
