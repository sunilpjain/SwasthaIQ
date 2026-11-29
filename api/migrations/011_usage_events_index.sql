-- DIG-42: the admin dashboard queries usage by date and doctor.
CREATE INDEX usage_events_user_at_idx ON usage_events (user_id, at DESC);
CREATE INDEX usage_events_type_at_idx ON usage_events (event_type, at DESC);
