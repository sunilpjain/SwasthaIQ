import { painChangeLine, type PatientDetail } from '@swasthyaiq/shared';
import type { CardInfo } from '../ui/accordion';
import { labText } from './summary-view';

/** One-line summaries of the patient summary cards (DIG-103). */
export function patientCards(
  d: PatientDetail,
  medicineCount: number,
  lastVisit: string | null,
  /** DIG-123: only for doctors whose specialty records a pain score. */
  showPain = false,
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
    ...(showPain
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
