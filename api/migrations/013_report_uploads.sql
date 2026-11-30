-- DIG-65: lab and narrative reports uploaded from the phone and read in the background (DIG-66).
-- Nothing read from a report is final: lab values stay unconfirmed until the doctor confirms them
-- (DIG-67), and only confirmed lab reports reach the patient summary and trends.

ALTER TABLE attachments
  ADD COLUMN status           text NOT NULL DEFAULT 'ready'
                              CHECK (status IN ('processing', 'ready', 'failed')),
  ADD COLUMN error_code       text,           -- why reading failed: a fixed code, never report text
  ADD COLUMN pages            integer CHECK (pages > 0),
  ADD COLUMN report_type      text,           -- narrative reports: e.g. "USG abdomen", as read
  ADD COLUMN report_date      date,           -- the date on the report, as read
  ADD COLUMN client_upload_id uuid,           -- the phone's id for the upload: a retry creates nothing twice
  ADD COLUMN read_at          timestamptz;

CREATE UNIQUE INDEX attachments_client_upload_idx
  ON attachments (created_by, client_upload_id) WHERE client_upload_id IS NOT NULL;
CREATE INDEX attachments_patient_idx ON attachments (patient_id, created_at DESC);

-- One lab report per uploaded file.
CREATE UNIQUE INDEX lab_reports_attachment_idx ON lab_reports (attachment_id) WHERE attachment_id IS NOT NULL;

-- What the deterministic checks found for each value (DIG-66).
ALTER TABLE lab_values
  ADD COLUMN abnormal boolean NOT NULL DEFAULT false,
  ADD COLUMN section  text,
  ADD COLUMN page     integer,
  ADD COLUMN checks   text[] NOT NULL DEFAULT '{}',
  ADD COLUMN position integer;  -- printed order on the report

UPDATE lab_values SET abnormal = true WHERE flag IS NOT NULL;
