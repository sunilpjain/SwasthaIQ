-- DIG-45: our own crash reporting (kept in India). source app: crashes, unhandled errors and
-- freezes reported by the phone; source api: the server's own unhandled errors. Scrubbed: names,
-- code locations and messages without quoted text or long numbers; never patient data.
CREATE TABLE crash_reports (
  id           uuid PRIMARY KEY,
  source       text NOT NULL CHECK (source IN ('app', 'api')),
  kind         text NOT NULL CHECK (kind IN ('crash', 'error', 'freeze')),
  user_id      uuid REFERENCES users (id),
  session_id   uuid,
  at           timestamptz NOT NULL,
  screen       text NOT NULL,
  app_version  text,
  name         text NOT NULL,
  message      text NOT NULL DEFAULT '',
  frames       text[] NOT NULL DEFAULT '{}',
  freeze_ms    integer,
  status_code  integer,
  received_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crash_reports_at_idx ON crash_reports (at DESC);
