-- DIG-63: scanned pages are read by two OCR engines, Textract and Claude vision, so we learn which
-- reads handwriting better. Both results are kept; a fixed rule picks the one the doctor sees.
--
-- attachments.ocr_attempts counts reading attempts for a scan. A failure that may pass (throttling,
-- network) is retried by the job queue up to 3 times; after the third the scan is marked failed.
ALTER TABLE attachments
  ADD COLUMN ocr_attempts integer NOT NULL DEFAULT 0;

-- One row per engine per scan. lines: [{ "page": 1, "text": "...", "confidence": 0.93 }], in
-- reading order; confidence is 0 to 1. chosen marks the read the doctor sees (at most one per scan).
CREATE TABLE scan_reads (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attachment_id    uuid NOT NULL REFERENCES attachments (id) ON DELETE CASCADE,
  engine           text NOT NULL CHECK (engine IN ('textract', 'vision')),
  status           text NOT NULL CHECK (status IN ('ok', 'failed')),
  error_code       text,
  lines            jsonb NOT NULL DEFAULT '[]'::jsonb,
  mean_confidence  numeric(4, 3),
  chosen           boolean NOT NULL DEFAULT false,
  ms               integer,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attachment_id, engine)
);

CREATE UNIQUE INDEX scan_reads_one_chosen ON scan_reads (attachment_id) WHERE chosen;

-- Settings the admin changes at run time. ocr_engine: both (default), textract or vision.
CREATE TABLE app_settings (
  key         text PRIMARY KEY,
  value       text NOT NULL,
  updated_by  uuid REFERENCES users (id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
