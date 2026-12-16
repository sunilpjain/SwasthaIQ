-- DIG-115: five more specialties join the prototype clinic (Sprint 5). The doctors' own logins
-- come in DIG-117; this only widens the allowed values.
ALTER TABLE users DROP CONSTRAINT users_specialty_check;
ALTER TABLE users ADD CONSTRAINT users_specialty_check CHECK (
  specialty IN ('gastro', 'eye', 'general_medicine', 'paediatrics', 'orthopaedics', 'pain', 'gynaecology')
);
