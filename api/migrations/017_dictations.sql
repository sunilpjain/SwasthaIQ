-- DIG-56/57: live dictation. One row per dictation (pauses and reconnects continue the same row)
-- and one row per final transcript segment, with the language the engine detected. Audio is not
-- stored. DIG-59 turns the transcript into field proposals.

CREATE TABLE dictations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id       uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  doctor_id      uuid NOT NULL REFERENCES users(id),
  engine         text NOT NULL,                -- e.g. 'sarvam'
  status         text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'stopped')),
  audio_seconds  numeric(8, 1) NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  stopped_at     timestamptz
);
CREATE INDEX dictations_visit_idx ON dictations (visit_id, created_at);

CREATE TABLE dictation_segments (
  dictation_id   uuid NOT NULL REFERENCES dictations(id) ON DELETE CASCADE,
  seq            integer NOT NULL CHECK (seq > 0),
  text           text NOT NULL,
  language       text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dictation_id, seq)
);
