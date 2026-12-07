-- DIG-64: once a scan is read, its text is structured by the LLM into proposals (same schema as
-- dictation) for the doctor to review beside the page.
--
-- Where structuring stands: pending (queued or running), done (proposals made), empty (nothing to
-- propose), failed (the doctor uses the lines read instead). Null for scans not structured: not
-- read yet, read before DIG-64, or added after the visit was signed.
ALTER TABLE attachments
  ADD COLUMN structure_status text
    CHECK (structure_status IN ('pending', 'done', 'empty', 'failed'));
