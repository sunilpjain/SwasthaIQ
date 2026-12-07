-- DIG-106: doctors add sample patients in the app (fictitious or altered name and age) and book
-- them into today's queue. added_by marks them apart from the built-in seed: the seed script,
-- "Reset queue" and the 2 am job never touch them, and "Clear test visits" keeps them.
ALTER TABLE patients ADD COLUMN added_by uuid REFERENCES users(id);
CREATE INDEX patients_added_by_idx ON patients (added_by) WHERE added_by IS NOT NULL;

-- Gender: M, F or O (other).
ALTER TABLE patients DROP CONSTRAINT patients_sex_check;
ALTER TABLE patients ADD CONSTRAINT patients_sex_check CHECK (sex IN ('M', 'F', 'O'));
