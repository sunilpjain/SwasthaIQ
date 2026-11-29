-- DIG-104: each doctor's default choice of consultation sections left off the printed A4. The
-- record and the stored signed PDF (DIG-72) always keep every section; this only shapes printouts.
CREATE TABLE print_preferences (
  user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hidden_sections  text[] NOT NULL DEFAULT '{}',
  updated_at       timestamptz NOT NULL DEFAULT now()
);
