-- DIG-126: signing past a pregnancy or breastfeeding warning is logged like the allergy and
-- duplicate warnings (DIG-71): the rule id only, e.g. "pregnancy:nsaid:avoid".
ALTER TABLE rx_overrides DROP CONSTRAINT rx_overrides_kind_check;
ALTER TABLE rx_overrides ADD CONSTRAINT rx_overrides_kind_check
  CHECK (kind IN ('allergy', 'duplicate', 'pregnancy'));
