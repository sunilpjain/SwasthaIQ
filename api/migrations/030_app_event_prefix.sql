-- DIG-45: app events named "app.error" were stored as "app.app.error" (the prefix was added twice),
-- so the admin Errors view never showed them. Renames the stored ones; the API no longer doubles it.
UPDATE usage_events SET event_type = substr(event_type, 5) WHERE event_type LIKE 'app.app.%';
