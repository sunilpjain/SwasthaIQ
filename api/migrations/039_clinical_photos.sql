-- DIG-132: dermatology clinical photos, each with a body site (a fixed list with no genital or
-- breast sites: the prototype keeps no intimate photos) and an optional side. Signed-visit photo
-- rules are unchanged (migration 021 triggers).
ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_photo_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_photo_type_check
  CHECK (photo_type IN ('fundus', 'slit_lamp', 'sketch', 'other', 'clinical'));

ALTER TABLE attachments
  ADD COLUMN body_site text CHECK (body_site IN (
    'scalp', 'face', 'neck', 'chest', 'back', 'abdomen', 'arm', 'forearm', 'hand', 'thigh', 'leg',
    'foot', 'nail', 'other')),
  ADD COLUMN photo_side text CHECK (photo_side IN ('left', 'right', 'both', 'midline'));

-- A clinical photo always names its site; other photos never do.
ALTER TABLE attachments
  ADD CONSTRAINT attachments_clinical_site CHECK (photo_type IS DISTINCT FROM 'clinical' OR body_site IS NOT NULL),
  ADD CONSTRAINT attachments_site_only_clinical CHECK (body_site IS NULL OR photo_type = 'clinical'),
  ADD CONSTRAINT attachments_side_only_clinical CHECK (photo_side IS NULL OR photo_type = 'clinical');

CREATE INDEX attachments_patient_photos ON attachments (patient_id, body_site) WHERE kind = 'photo';
