-- DIG-120: vaccine doses given to a child, against the IAP schedule (shared/src/immunisation).
-- A dose belongs to the patient; when it was recorded in a visit, it is read-only once that visit
-- is signed (like the note). Corrections are new rows that replace the old one, with a reason; the
-- old row is kept.
CREATE TABLE immunisations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id   uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  dose_id      text NOT NULL CHECK (dose_id ~ '^[a-z0-9-]{1,40}$'),
  given_on     date NOT NULL,
  -- Given at another clinic; the date may be approximate.
  elsewhere    boolean NOT NULL DEFAULT false,
  brand        text CHECK (length(brand) <= 80),
  batch        text CHECK (length(batch) <= 40),
  -- 'scanned' only after the doctor confirmed it from a vaccination card.
  source       text NOT NULL DEFAULT 'typed' CHECK (source IN ('typed', 'scanned')),
  visit_id     uuid REFERENCES visits(id) ON DELETE CASCADE,
  replaces     uuid REFERENCES immunisations(id) ON DELETE CASCADE,
  reason       text CHECK (length(reason) <= 200),
  removed      boolean NOT NULL DEFAULT false,
  recorded_by  uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (replaces IS NULL OR reason IS NOT NULL),
  CHECK (NOT removed OR replaces IS NOT NULL)
);
CREATE INDEX immunisations_patient ON immunisations (patient_id);
-- A record is corrected at most once (the correction can itself be corrected).
CREATE UNIQUE INDEX immunisations_replaces ON immunisations (replaces) WHERE replaces IS NOT NULL;

-- Read-only once its visit is signed, except for the admin "Clear test visits" action.
CREATE FUNCTION swasthyaiq_guard_immunisation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.visit_id IS NOT NULL
     AND coalesce(current_setting('swasthyaiq.allow_test_clear', true), '') <> 'on'
     AND EXISTS (SELECT 1 FROM visits v WHERE v.id = OLD.visit_id AND v.status = 'signed') THEN
    RAISE EXCEPTION 'immunisation recorded in a signed visit is read-only; add a correction'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE TRIGGER immunisations_signed_read_only
  BEFORE UPDATE OR DELETE ON immunisations
  FOR EACH ROW EXECUTE FUNCTION swasthyaiq_guard_immunisation();
