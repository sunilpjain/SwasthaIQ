-- DIG-94: photos on a visit (fundus, slit-lamp, a photo of a paper sketch, other), kept in the
-- private files bucket like reports and scans. kind = 'photo' rows carry a type; eye photos may
-- name the eye. Keys hold ids only.
ALTER TABLE attachments
  ADD COLUMN photo_type text CHECK (photo_type IN ('fundus', 'slit_lamp', 'sketch', 'other')),
  ADD COLUMN eye text CHECK (eye IN ('OD', 'OS', 'OU'));

ALTER TABLE attachments
  ADD CONSTRAINT attachments_photo_type CHECK ((kind = 'photo') = (photo_type IS NOT NULL));

-- Photos and scanned pages of a signed visit stay with the record: they cannot be removed. Photos
-- may still be added after signing (shown as added later). The admin "Clear test visits" action
-- is the only exception, as for the other signed-visit rules (001).
CREATE FUNCTION swasthyaiq_keep_signed_visit_files() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.kind IN ('photo', 'scan') AND OLD.visit_id IS NOT NULL
     AND NOT swasthyaiq_test_clear_allowed()
     AND EXISTS (SELECT 1 FROM visits WHERE id = OLD.visit_id AND status = 'signed') THEN
    RAISE EXCEPTION 'files of signed visit % cannot be removed', OLD.visit_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER attachments_keep_signed_visit_files
  BEFORE DELETE ON attachments
  FOR EACH ROW EXECUTE FUNCTION swasthyaiq_keep_signed_visit_files();
