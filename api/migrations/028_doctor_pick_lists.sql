-- DIG-107: each doctor's own tap-to-add lists, stored as changes to the built-in lists. Option
-- text is free text and is never logged.
CREATE TABLE doctor_pick_lists (
  user_id           uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  list_id           text NOT NULL,
  hidden            text[] NOT NULL DEFAULT '{}',
  added             text[] NOT NULL DEFAULT '{}',
  order_labels      text[] NOT NULL DEFAULT '{}',
  client_updated_at timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, list_id)
);
