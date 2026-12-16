-- DIG-124: left / right / both for limbs and joints (orthopaedics, pain), next to the eye's
-- OD / OS / OU, and recovery plans after surgery or injury.
--
-- Numbered 033 so it doesn't clash with 032 (DIG-116, date of birth) whichever merges first;
-- migrations are applied by name.
ALTER TABLE visit_diagnoses ADD COLUMN side text CHECK (side IN ('left', 'right', 'both'));
ALTER TABLE rx_lines ADD COLUMN side text CHECK (side IN ('left', 'right', 'both'));

-- A plan belongs to the patient, not to a visit. What is reached at each visit is stored in
-- consult_fields (section 'recovery'), so the signed-visit triggers keep it read-only.
CREATE TABLE recovery_plans (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id  uuid NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id   uuid NOT NULL REFERENCES users(id),
  template    text NOT NULL CHECK (template IN ('tkr', 'thr', 'acl', 'fracture', 'other')),
  title       text NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  side        text CHECK (side IN ('left', 'right', 'both')),
  start_date  date NOT NULL,
  -- Copied from the template when the plan starts: [{ id, label, week }].
  milestones  jsonb NOT NULL,
  closed_on   date,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- One open plan per patient: the consult shows that one.
CREATE UNIQUE INDEX recovery_plans_one_open ON recovery_plans (patient_id) WHERE closed_on IS NULL;
