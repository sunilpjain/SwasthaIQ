-- DIG-55: values proposed by dictation or scanning wait here until the doctor decides. Accept or
-- Edit writes the value into the note (consult_fields, source dictated / scanned, confirmed);
-- Reject drops it. Nothing proposed reaches the note before that.

CREATE TABLE field_proposals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id       uuid NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  batch_id       uuid NOT NULL,          -- one dictation or one scanned document
  position       integer NOT NULL,       -- order within the batch, as the note reads
  source         text NOT NULL CHECK (source IN ('dictated', 'scanned')),
  attachment_id  uuid REFERENCES attachments(id) ON DELETE SET NULL,  -- scans: the page photo
  section        text NOT NULL,
  key            text NOT NULL,
  value          text NOT NULL,
  confidence     numeric(4, 3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  alternatives   text[] NOT NULL DEFAULT '{}',
  status         text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'accepted', 'edited', 'rejected')),
  decided_by     uuid REFERENCES users(id),
  decided_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX field_proposals_visit_idx ON field_proposals (visit_id, status);
