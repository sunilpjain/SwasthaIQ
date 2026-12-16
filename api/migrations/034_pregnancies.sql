-- DIG-125: pregnancy care (gynaecology). A pregnancy belongs to the patient, not a visit; its
-- status shows to every doctor. EDD and weeks are worked out in code (shared/src/note/pregnancy.ts).
CREATE TABLE pregnancies (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id            uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  recorded_by           uuid NOT NULL REFERENCES users(id),
  lmp                   date,
  scan_edd              date,
  gravida               smallint NOT NULL CHECK (gravida BETWEEN 1 AND 20),
  para                  smallint NOT NULL CHECK (para BETWEEN 0 AND 20),
  living                smallint NOT NULL CHECK (living BETWEEN 0 AND 20),
  abortions             smallint NOT NULL CHECK (abortions BETWEEN 0 AND 20),
  normal_deliveries     smallint NOT NULL CHECK (normal_deliveries BETWEEN 0 AND 20),
  caesarean_deliveries  smallint NOT NULL CHECK (caesarean_deliveries BETWEEN 0 AND 20),
  risk_flags            text[] NOT NULL DEFAULT '{}',
  risk_other            text CHECK (length(risk_other) <= 200),
  outcome               text CHECK (outcome IN ('delivered', 'miscarriage', 'termination')),
  ended_on              date,
  -- Delivered only: breastfeeding while today is before this date (6 months by default).
  breastfeeding_until   date,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (lmp IS NOT NULL OR scan_edd IS NOT NULL),
  CHECK ((outcome IS NULL) = (ended_on IS NULL)),
  CHECK (breastfeeding_until IS NULL OR outcome = 'delivered')
);

-- One ongoing pregnancy per patient.
CREATE UNIQUE INDEX pregnancies_one_ongoing ON pregnancies (patient_id) WHERE outcome IS NULL;
CREATE INDEX pregnancies_patient ON pregnancies (patient_id);
