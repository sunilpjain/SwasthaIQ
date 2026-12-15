-- DIG-129: dermatology prescribes creams, ointments, gels, lotions and shampoos. A topical line
-- records where it goes ("both elbows"). Signed prescriptions stay read-only (existing triggers).
ALTER TABLE rx_lines DROP CONSTRAINT IF EXISTS rx_lines_route_check;
ALTER TABLE rx_lines ADD CONSTRAINT rx_lines_route_check CHECK (route IN ('oral', 'eye', 'topical'));
ALTER TABLE rx_lines ADD COLUMN apply_to text CHECK (char_length(apply_to) <= 80);
