-- DIG-116: optional date of birth, so a child's age can be shown in months and later stories can
-- work out growth centiles, vaccines due and milestones. age_years stays for patients without one
-- (and is filled from the date of birth when a patient is added with it). Synthetic patients only.
ALTER TABLE patients ADD COLUMN date_of_birth date
  CHECK (date_of_birth IS NULL OR date_of_birth > DATE '1900-01-01');
