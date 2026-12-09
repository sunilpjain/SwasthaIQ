-- DIG-92: optional "worked / didn't work" feedback after Sign & save. One row per visit; sending
-- again replaces it. The note is free text (typed, or a voice note turned into text; the audio is
-- not kept) and is never logged.
CREATE TABLE consult_feedback (
  visit_id      uuid PRIMARY KEY REFERENCES visits (id) ON DELETE CASCADE,
  doctor_id     uuid NOT NULL REFERENCES users (id),
  outcome       text NOT NULL CHECK (outcome IN ('worked', 'not_worked')),
  areas         text[] NOT NULL DEFAULT '{}',
  note          text,
  voice_status  text NOT NULL CHECK (voice_status IN ('none', 'done', 'empty', 'failed')),
  voice_seconds numeric(6, 1),
  transcript    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (outcome = 'not_worked' OR cardinality(areas) = 0),
  CHECK (outcome = 'worked' OR cardinality(areas) > 0)
);
CREATE INDEX consult_feedback_created_idx ON consult_feedback (created_at DESC);
