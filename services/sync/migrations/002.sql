-- Daily public-literature learning content is independent of the personal sync
-- snapshot. Only the local worker writes these tables; browser APIs are read-only.
BEGIN;

CREATE TABLE IF NOT EXISTS workbench_daily_learning_runs (
  run_date date PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('running', 'completed', 'partial', 'failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  case_count integer NOT NULL DEFAULT 0 CHECK (case_count BETWEEN 0 AND 2),
  lesson_count integer NOT NULL DEFAULT 0 CHECK (lesson_count BETWEEN 0 AND 1),
  message text CHECK (message IS NULL OR message ~ '^[a-z0-9_]{1,64}$'),
  CHECK ((status = 'running' AND finished_at IS NULL) OR (status <> 'running' AND finished_at IS NOT NULL)),
  CHECK (status <> 'completed' OR (case_count = 2 AND lesson_count = 1))
);

CREATE TABLE IF NOT EXISTS workbench_daily_learning_entries (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$'),
  kind text NOT NULL CHECK (kind IN ('case', 'lesson')),
  date date NOT NULL,
  title text NOT NULL,
  english_title text NOT NULL,
  specialty text NOT NULL,
  summary text NOT NULL,
  topic_key text NOT NULL,
  primary_source_key text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workbench_daily_learning_entries_date_idx
  ON workbench_daily_learning_entries (date DESC, kind, id);
CREATE UNIQUE INDEX IF NOT EXISTS workbench_daily_learning_case_source_idx
  ON workbench_daily_learning_entries (primary_source_key) WHERE kind = 'case';

COMMIT;
