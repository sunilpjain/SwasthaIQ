-- DIG-122: signing past a child's dose warning (mg/kg/day outside the usual range, or above the
-- maximum single or daily dose) is logged like the other Rx warnings (DIG-71): the rule id only,
-- e.g. "dose:high".
ALTER TABLE rx_overrides DROP CONSTRAINT rx_overrides_kind_check;
ALTER TABLE rx_overrides ADD CONSTRAINT rx_overrides_kind_check
  CHECK (kind IN ('allergy', 'duplicate', 'pregnancy', 'dose'));
