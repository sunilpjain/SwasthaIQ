-- DIG-77: rates that turn recorded AI units into rupees, and the fixed AWS cost per month.
-- Starting values are list prices (Dec 2026); the admin edits them on the Cost tab.
CREATE TABLE cost_rates (
  id          text PRIMARY KEY,
  label       text NOT NULL,
  per         text NOT NULL,
  currency    text NOT NULL CHECK (currency IN ('INR', 'USD')),
  price       numeric(14, 4) NOT NULL CHECK (price >= 0),
  sort        integer NOT NULL,
  updated_by  uuid REFERENCES users (id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO cost_rates (id, label, per, currency, price, sort) VALUES
  ('usd_inr', 'US dollar in rupees', 'US$ 1', 'INR', 85, 1),
  ('sarvam_stt', 'Sarvam speech to text (saaras v4, streaming)', 'audio minute', 'INR', 0.49, 2),
  ('textract_page', 'Textract page read (AnalyzeDocument, tables)', 'page', 'USD', 0.015, 3),
  ('opus5_input', 'Claude Opus 5 on Bedrock, input', 'million tokens', 'USD', 5, 4),
  ('opus5_output', 'Claude Opus 5 on Bedrock, output', 'million tokens', 'USD', 25, 5),
  ('aws_fixed_month', 'Fixed AWS: server, database, storage, network', 'month', 'INR', 3200, 6);
