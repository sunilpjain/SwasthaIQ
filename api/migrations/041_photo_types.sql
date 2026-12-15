-- DIG-127: photo types for the new specialties: an X-ray or scan film, a wound, a USG report and
-- an ECG. Signed-visit photo rules are unchanged (migration 021 triggers).
ALTER TABLE attachments DROP CONSTRAINT attachments_photo_type_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_photo_type_check
  CHECK (photo_type IN ('fundus', 'slit_lamp', 'sketch', 'other', 'clinical', 'xray', 'wound', 'usg_report', 'ecg'));
