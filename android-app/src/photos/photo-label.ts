import { PHOTO_TYPE_LABEL, photoSiteLabel, type PhotoDetails, type VisitPhoto } from '@swasthyaiq/shared';
import { istTime } from '../queue/queue-view';

/** "Fundus · OD", "Sketch", "Clinical · Right forearm" (DIG-132). */
export function photoTitle(p: PhotoDetails): string {
  const site = photoSiteLabel({ bodySite: p.bodySite ?? null, side: p.side ?? null });
  return [PHOTO_TYPE_LABEL[p.photoType], p.eye, site].filter(Boolean).join(' · ');
}

/** Under the thumbnail: who added it and when, and whether it came after signing. */
export function photoLine(p: VisitPhoto): string {
  return `${istTime(p.createdAt)}${p.addedAfterSigning ? ' · added after signing' : ''}`;
}
