-- Removed tracking records keep their original observations for recovery.
BEGIN;

ALTER TABLE workbench_submissions
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz CHECK (deleted_at IS NULL OR NOT enabled),
  ADD COLUMN IF NOT EXISTS detail_url text CHECK (detail_url IS NULL OR (
    provider = 'bmmb' AND detail_url ~ '^https://submission\.springernature\.com/submission-details/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  )),
  DROP CONSTRAINT IF EXISTS workbench_submissions_provider_title_key_key,
  DROP CONSTRAINT IF EXISTS workbench_submissions_provider_manuscript_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS workbench_submissions_active_title_idx ON workbench_submissions (provider, title_key) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS workbench_submissions_active_manuscript_idx ON workbench_submissions (provider, manuscript_key) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS workbench_submissions_active_detail_idx ON workbench_submissions (detail_url) WHERE deleted_at IS NULL AND detail_url IS NOT NULL;

COMMIT;
