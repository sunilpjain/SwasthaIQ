-- DIG-75: sign-ins for the admin dashboard. Cognito puts the time of the original sign-in
-- (auth_time) in every access token and keeps it across renewals, so each new auth_time seen for a
-- user is one sign-in. The API records it the first time it sees it. Ids and times only.
CREATE TABLE user_sign_ins (
  user_id       uuid        NOT NULL REFERENCES users(id),
  auth_time     timestamptz NOT NULL,
  client        text        NOT NULL CHECK (client IN ('android', 'admin-web', 'other')),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, auth_time)
);
CREATE INDEX user_sign_ins_auth_time_idx ON user_sign_ins (auth_time);
