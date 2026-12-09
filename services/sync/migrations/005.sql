-- Extensible journal portals, account discovery, smart URL auto-fill,
-- and removal of the mandatory first-author confirmation gate.
BEGIN;

ALTER TABLE workbench_submission_providers
  DROP CONSTRAINT IF EXISTS workbench_submission_providers_id_check,
  ADD COLUMN IF NOT EXISTS label text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'generic',
  ADD COLUMN IF NOT EXISTS login_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS discovered_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS discovered_at timestamptz;

ALTER TABLE workbench_submission_providers
  DROP CONSTRAINT IF EXISTS workbench_submission_providers_id_slug_check,
  ADD CONSTRAINT workbench_submission_providers_id_slug_check CHECK (id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  DROP CONSTRAINT IF EXISTS workbench_submission_providers_platform_check,
  ADD CONSTRAINT workbench_submission_providers_platform_check CHECK (platform IN (
    'snapp', 'ejp', 'editorial-manager', 'scholarone', 'wiley', 'mdpi', 'frontiers', 'nature-mts', 'generic'
  )),
  DROP CONSTRAINT IF EXISTS workbench_submission_providers_discovered_items_check,
  ADD CONSTRAINT workbench_submission_providers_discovered_items_check CHECK (jsonb_typeof(discovered_items) = 'array');

UPDATE workbench_submission_providers
  SET label = 'Springer Nature',
      platform = 'snapp',
      login_url = 'https://link.springernature.com/home/'
  WHERE id = 'bmmb' AND (label = '' OR login_url = '');

UPDATE workbench_submission_providers
  SET label = 'IOVS',
      platform = 'ejp',
      login_url = 'https://iovs.msubmit.net/'
  WHERE id = 'iovs' AND (label = '' OR login_url = '');

ALTER TABLE workbench_submissions
  ADD COLUMN IF NOT EXISTS journal_name text CHECK (journal_name IS NULL OR char_length(journal_name) BETWEEN 1 AND 200),
  ADD COLUMN IF NOT EXISTS auto_fill_identity boolean NOT NULL DEFAULT false,
  ALTER COLUMN first_author_confirmed SET DEFAULT true,
  DROP CONSTRAINT IF EXISTS workbench_submissions_first_author_confirmed_check,
  DROP CONSTRAINT IF EXISTS workbench_submissions_detail_url_check;

ALTER TABLE workbench_submissions
  ADD CONSTRAINT workbench_submissions_detail_url_check CHECK (detail_url IS NULL OR (
    char_length(detail_url) BETWEEN 1 AND 500 AND detail_url ~ '^https://'
  ));

UPDATE workbench_submissions
  SET journal_name = CASE provider
    WHEN 'bmmb' THEN 'BMMB'
    WHEN 'iovs' THEN 'IOVS'
    ELSE provider
  END
  WHERE journal_name IS NULL;

ALTER TABLE workbench_submission_jobs
  DROP CONSTRAINT IF EXISTS workbench_submission_jobs_action_check,
  ADD CONSTRAINT workbench_submission_jobs_action_check CHECK (action IN ('connect', 'refresh', 'discover'));

COMMIT;
