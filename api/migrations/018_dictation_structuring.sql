-- DIG-59: a stopped dictation is structured by the LLM into proposals for the doctor to review.
--
-- field_proposals gains a kind. 'field' proposals fill one consult field (as before). The other
-- kinds add to a list on the visit when accepted: a prescription line, an ordered test, a diagnosis,
-- or set the follow-up. Their structured value is in payload; value is the readable text shown to
-- the doctor.
ALTER TABLE field_proposals
  ADD COLUMN kind text NOT NULL DEFAULT 'field'
    CHECK (kind IN ('field', 'rx_line', 'investigation', 'diagnosis', 'follow_up')),
  ADD COLUMN payload jsonb;

ALTER TABLE field_proposals
  ADD CONSTRAINT field_proposals_payload_kind
    CHECK ((kind = 'field') = (payload IS NULL));

-- Where structuring stands: pending (queued or running), done (proposals made), empty (nothing to
-- propose), failed (the doctor uses the transcript instead). Null for dictations still open.
ALTER TABLE dictations
  ADD COLUMN structure_status text
    CHECK (structure_status IN ('pending', 'done', 'empty', 'failed'));
