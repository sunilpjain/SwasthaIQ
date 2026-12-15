import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BODY_SITES,
  comparePhotos,
  photoSiteLabel,
  photoSites,
  SPECIALTIES,
  SPECIALTY,
  type PatientPhoto,
} from './index';

const photo = (o: Partial<PatientPhoto>): PatientPhoto => ({
  id: 'p',
  patientId: 'x',
  visitId: 'v1',
  photoType: 'clinical',
  eye: null,
  bodySite: 'forearm',
  side: 'right',
  mimeType: 'image/jpeg',
  bytes: 1,
  createdAt: '2026-12-01T05:00:00.000Z',
  createdByName: 'Dr',
  addedAfterSigning: false,
  canRemove: false,
  visitDate: '2026-12-01',
  ...o,
});

test('no genital or breast sites: the prototype keeps no intimate photos (DIG-132)', () => {
  for (const s of BODY_SITES) assert.ok(!/genit|breast|groin|perine|penis|vulv|scrot|anal/i.test(s), s);
  assert.equal(BODY_SITES.length, 14);
});

test('clinical photos for dermatology (first), the reminder for dermatology and urology', () => {
  assert.equal(SPECIALTY.dermatology.photoTypes[0], 'clinical');
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].intimatePhotoReminder),
    ['urology', 'dermatology'],
  );
  assert.deepEqual(
    SPECIALTIES.filter((s) => SPECIALTY[s].photoCompare),
    ['dermatology'],
  );
});

test('site labels', () => {
  assert.equal(photoSiteLabel({ bodySite: 'forearm', side: 'right' }), 'Right forearm');
  assert.equal(photoSiteLabel({ bodySite: 'back', side: 'both' }), 'Back, both sides');
  assert.equal(photoSiteLabel({ bodySite: 'scalp', side: null }), 'Scalp');
  assert.equal(photoSiteLabel({ bodySite: null, side: null }), null);
});

test('compare: sites by how many visits, one site oldest visit first', () => {
  const photos = [
    photo({ id: 'c', visitId: 'v3', visitDate: '2026-12-10' }),
    photo({ id: 'a', visitId: 'v1', visitDate: '2026-10-01' }),
    photo({ id: 'b', visitId: 'v2', visitDate: '2026-11-05' }),
    photo({ id: 's', visitId: 'v2', visitDate: '2026-11-05', bodySite: 'scalp', side: null }),
    photo({
      id: 'k',
      visitId: 'v2',
      visitDate: '2026-11-05',
      photoType: 'sketch',
      bodySite: null,
      side: null,
    }),
  ];
  assert.deepEqual(photoSites(photos), [
    { site: 'forearm', visits: 3 },
    { site: 'scalp', visits: 1 },
  ]);
  assert.deepEqual(
    comparePhotos(photos, 'forearm').map((p) => p.id),
    ['a', 'b', 'c'],
  );
});
