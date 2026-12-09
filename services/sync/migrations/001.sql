-- Run explicitly before starting the application. No request performs DDL.
BEGIN;

CREATE TABLE IF NOT EXISTS workbench_sync_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  server_id uuid NOT NULL,
  revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
  content_hash text,
  snapshot jsonb,
  updated_at timestamptz,
  CHECK ((revision = 0 AND content_hash IS NULL AND snapshot IS NULL AND updated_at IS NULL)
    OR (revision > 0 AND content_hash IS NOT NULL AND snapshot IS NOT NULL AND updated_at IS NOT NULL))
);
INSERT INTO workbench_sync_state (singleton, server_id) VALUES (true, gen_random_uuid()) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS workbench_sync_versions (
  revision bigint PRIMARY KEY CHECK (revision > 0),
  content_hash text NOT NULL,
  snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Receipts retain only hashes and revision metadata; the incoming retry supplies
-- the already-verified payload needed to reconstruct its original response.
CREATE TABLE IF NOT EXISTS workbench_sync_mutations (
  mutation_id uuid PRIMARY KEY,
  request_hash text NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workbench_sync_sessions (
  token_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS workbench_sync_sessions_expires_idx ON workbench_sync_sessions (expires_at);

CREATE TABLE IF NOT EXISTS workbench_sync_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action text NOT NULL CHECK (action IN ('session.login', 'session.logout', 'snapshot.write', 'database_restore')),
  revision bigint,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
-- Also update an existing initial-install table when the explicit migration is
-- rerun; this never runs in an application request and preserves audit rows.
ALTER TABLE workbench_sync_audit DROP CONSTRAINT IF EXISTS workbench_sync_audit_action_check;
ALTER TABLE workbench_sync_audit ADD CONSTRAINT workbench_sync_audit_action_check
  CHECK (action IN ('session.login', 'session.logout', 'snapshot.write', 'database_restore'));

CREATE TABLE IF NOT EXISTS workbench_backup_status (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  last_success_at timestamptz,
  last_restore_check_at timestamptz,
  last_error_at timestamptz
);
INSERT INTO workbench_backup_status (singleton) VALUES (true) ON CONFLICT DO NOTHING;

COMMIT;
