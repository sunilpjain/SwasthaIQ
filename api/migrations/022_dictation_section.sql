-- DIG-60: Dictate is offered on both consult pages: Consult (history and examination) and
-- Orders & Rx. Each page lists only the dictations made on it. Earlier dictations were all made
-- on the Consult page.
ALTER TABLE dictations
  ADD COLUMN section text NOT NULL DEFAULT 'history'
    CHECK (section IN ('history', 'orders'));
