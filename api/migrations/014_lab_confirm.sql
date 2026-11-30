-- DIG-67: the doctor confirms the values read from a lab report (edit or reject any line, add a
-- missed one). Only confirmed reports reach the patient summary, trends and the visit record.

ALTER TABLE lab_reports
  ADD COLUMN confirmed_by uuid REFERENCES users(id),
  ADD COLUMN confirmed_at timestamptz;

-- true when the doctor changed or typed this line; counted for the validation metrics.
ALTER TABLE lab_values ADD COLUMN edited boolean NOT NULL DEFAULT false;
