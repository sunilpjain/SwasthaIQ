-- DIG-127: injections (IM / IV / local), vaginal pessaries and gels, skin patches and inhalers for
-- the new specialties. Signed prescriptions stay read-only (existing triggers).
ALTER TABLE rx_lines DROP CONSTRAINT rx_lines_route_check;
ALTER TABLE rx_lines ADD CONSTRAINT rx_lines_route_check
  CHECK (route IN ('oral', 'eye', 'topical', 'injection', 'vaginal', 'transdermal', 'inhaled'));
