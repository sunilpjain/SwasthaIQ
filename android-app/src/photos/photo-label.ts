import { PHOTO_TYPE_LABEL, type PhotoEye, type PhotoType, type VisitPhoto } from '@swasthyaiq/shared';
import { istTime } from '../queue/queue-view';

/** "Fundus · OD", "Sketch". */
export function photoTitle(p: { photoType: PhotoType; eye: PhotoEye | null }): string {
  return `${PHOTO_TYPE_LABEL[p.photoType]}${p.eye ? ` · ${p.eye}` : ''}`;
}

/** Under the thumbnail: who added it and when, and whether it came after signing. */
export function photoLine(p: VisitPhoto): string {
  return `${istTime(p.createdAt)}${p.addedAfterSigning ? ' · added after signing' : ''}`;
}
