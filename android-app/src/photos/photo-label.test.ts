import type { VisitPhoto } from '@swasthyaiq/shared';
import { SPECIALTY } from '@swasthyaiq/shared';
import { photoLine, photoTitle } from './photo-label';

const photo: VisitPhoto = {
  id: 'ph1',
  patientId: 'p1',
  visitId: 'v1',
  photoType: 'fundus',
  eye: 'OD',
  bodySite: null,
  side: null,
  mimeType: 'image/jpeg',
  bytes: 1000,
  createdAt: '2026-12-07T05:12:00Z',
  createdByName: 'Dr. Samradnyee Shah',
  addedAfterSigning: false,
  canRemove: true,
};

describe('visit photo labels (DIG-94)', () => {
  it.each([
    [{ photoType: 'fundus' as const, eye: 'OD' as const }, 'Fundus · OD'],
    [{ photoType: 'slit_lamp' as const, eye: 'OU' as const }, 'Slit-lamp · OU'],
    [{ photoType: 'sketch' as const, eye: null }, 'Sketch'],
    [
      { photoType: 'clinical' as const, eye: null, bodySite: 'forearm' as const, side: 'right' as const },
      'Clinical · Right forearm',
    ],
  ])('%j → %s', (p, want) => {
    expect(photoTitle(p)).toBe(want);
  });

  it('says when it was added, and if after signing', () => {
    expect(photoLine(photo)).toBe('10:42 am');
    expect(photoLine({ ...photo, addedAfterSigning: true })).toBe('10:42 am · added after signing');
  });

  it('offers eye types first in an eye consult, sketch first in gastro', () => {
    expect(SPECIALTY.eye.photoTypes[0]).toBe('fundus');
    expect(SPECIALTY.gastro.photoTypes).toEqual(['sketch', 'other']);
  });
});
