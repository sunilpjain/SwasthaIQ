-- Parts of a lab report kept as text, as printed, instead of as lab values: e.g. a urine culture's
-- antibiotic sensitivity table (drug, S / I / R, MIC). Shown to the doctor; never trended.
-- A list of { "title": ..., "text": ... } (2 Dec 2026 feedback).
ALTER TABLE lab_reports ADD COLUMN text_blocks jsonb NOT NULL DEFAULT '[]';
