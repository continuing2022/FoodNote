CREATE TABLE image_moderation_requests (
  id uuid PRIMARY KEY,
  owner text NOT NULL,
  trace_id text UNIQUE,
  mime_type text NOT NULL,
  image_bytes bytea,
  expires_at timestamptz NOT NULL
);

CREATE INDEX ON image_moderation_requests (expires_at);

CREATE TABLE image_moderation_results (
  trace_id text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('pass', 'rejected', 'failed')),
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ON image_moderation_results (received_at);
