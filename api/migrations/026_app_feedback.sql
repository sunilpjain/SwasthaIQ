-- DIG-78: feedback from the button on every app screen. The note is free text (typed, or a voice
-- note turned into text; the audio is not kept). Never logged.
CREATE TABLE app_feedback (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users (id),
  screen        text NOT NULL,
  app_version   text NOT NULL,
  note          text,
  voice_status  text NOT NULL CHECK (voice_status IN ('none', 'done', 'empty', 'failed')),
  voice_seconds numeric(6, 1),
  transcript    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (note IS NOT NULL OR voice_status <> 'none')
);
CREATE INDEX app_feedback_created_idx ON app_feedback (created_at DESC);
