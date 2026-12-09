-- Submission tracking is server-owned and never mutates the workspace snapshot.
-- No credentials, cookies, raw pages, or browser profiles belong in these tables.
BEGIN;

CREATE TABLE IF NOT EXISTS workbench_submission_providers (
  id text PRIMARY KEY CHECK (id IN ('bmmb', 'iovs')),
  connection_state text NOT NULL DEFAULT 'disconnected' CHECK (connection_state IN ('disconnected', 'login_required', 'connecting', 'connected', 'error')),
  last_checked_at timestamptz,
  last_success_at timestamptz,
  error_code text CHECK (error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,64}$'),
  auto_refresh boolean NOT NULL DEFAULT true,
  next_refresh_at timestamptz
);
INSERT INTO workbench_submission_providers (id) VALUES ('bmmb'), ('iovs') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS workbench_submission_service (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  heartbeat_at timestamptz
);
INSERT INTO workbench_submission_service (singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS workbench_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL REFERENCES workbench_submission_providers(id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 1000),
  title_key text NOT NULL,
  manuscript_id text CHECK (manuscript_id IS NULL OR char_length(manuscript_id) BETWEEN 1 AND 160),
  manuscript_key text,
  project_id text CHECK (project_id IS NULL OR char_length(project_id) BETWEEN 1 AND 160),
  first_author_confirmed boolean NOT NULL CHECK (first_author_confirmed),
  enabled boolean NOT NULL DEFAULT true,
  raw_status text CHECK (raw_status IS NULL OR char_length(raw_status) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'unknown' CHECK (status IN ('submitted', 'technical-check', 'with-editor', 'reviewer-invited', 'under-review', 'reviews-received', 'decision-pending', 'revision-requested', 'revision-submitted', 'accepted', 'rejected', 'withdrawn', 'published', 'unknown')),
  status_date date,
  last_checked_at timestamptz,
  last_success_at timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z0-9_]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, title_key),
  UNIQUE (provider, manuscript_key)
);

CREATE TABLE IF NOT EXISTS workbench_submission_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES workbench_submissions(id),
  raw_status text NOT NULL CHECK (char_length(raw_status) BETWEEN 1 AND 500),
  status text NOT NULL CHECK (status IN ('submitted', 'technical-check', 'with-editor', 'reviewer-invited', 'under-review', 'reviews-received', 'decision-pending', 'revision-requested', 'revision-submitted', 'accepted', 'rejected', 'withdrawn', 'published', 'unknown')),
  status_date date,
  observed_at timestamptz NOT NULL,
  UNIQUE (submission_id, observed_at)
);
CREATE INDEX IF NOT EXISTS workbench_submission_history_submission_idx ON workbench_submission_history (submission_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS workbench_submission_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL REFERENCES workbench_submission_providers(id),
  action text NOT NULL CHECK (action IN ('connect', 'refresh')),
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'succeeded', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  heartbeat_at timestamptz,
  finished_at timestamptz,
  error_code text CHECK (error_code IS NULL OR error_code ~ '^[a-z0-9_]{1,64}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS workbench_submission_jobs_active_provider_idx ON workbench_submission_jobs (provider) WHERE state IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS workbench_submission_jobs_queued_idx ON workbench_submission_jobs (created_at) WHERE state = 'queued';

COMMIT;
