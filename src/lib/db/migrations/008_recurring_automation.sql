-- Phase 9: user-scoped recurring searches, DB-backed task queue, locks, retries and dead-letter history.
-- Cloud Scheduler/Functions adapters call the authenticated dispatcher endpoints; no cloud resource is
-- created implicitly by this migration.

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS automation_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS automation_timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS automation_max_jobs_per_run INTEGER NOT NULL DEFAULT 25
    CHECK (automation_max_jobs_per_run BETWEEN 1 AND 200),
  ADD COLUMN IF NOT EXISTS automation_max_drafts_per_run INTEGER NOT NULL DEFAULT 5
    CHECK (automation_max_drafts_per_run BETWEEN 0 AND 50);

CREATE TABLE IF NOT EXISTS saved_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saved_searches_user
  ON saved_searches (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS search_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  saved_search_id UUID NOT NULL REFERENCES saved_searches(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  cadence TEXT NOT NULL CHECK (cadence IN ('hourly', 'daily', 'weekly', 'monthly')),
  time_of_day TEXT NOT NULL DEFAULT '09:00' CHECK (time_of_day ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  day_of_week INTEGER CHECK (day_of_week BETWEEN 0 AND 6),
  day_of_month INTEGER CHECK (day_of_month BETWEEN 1 AND 31),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  paused BOOLEAN NOT NULL DEFAULT false,
  match_threshold INTEGER NOT NULL DEFAULT 65 CHECK (match_threshold BETWEEN 0 AND 100),
  auto_prepare BOOLEAN NOT NULL DEFAULT false,
  submission_mode TEXT NOT NULL DEFAULT 'off' CHECK (submission_mode IN ('off', 'assisted')),
  next_run_at TIMESTAMPTZ NOT NULL,
  last_run_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_schedules_due
  ON search_schedules (paused, next_run_at) WHERE paused = false;
CREATE INDEX IF NOT EXISTS idx_schedules_user
  ON search_schedules (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS automation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  schedule_id UUID REFERENCES search_schedules(id) ON DELETE SET NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('manual', 'schedule', 'dispatcher')),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'running', 'succeeded', 'partial', 'failed', 'dead_letter'
  )),
  scheduled_for TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_runs_user
  ON automation_runs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_runs_schedule
  ON automation_runs (schedule_id, scheduled_for DESC);

CREATE TABLE IF NOT EXISTS automation_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  run_id UUID NOT NULL REFERENCES automation_runs(id) ON DELETE CASCADE,
  schedule_id UUID REFERENCES search_schedules(id) ON DELETE SET NULL,
  task_type TEXT NOT NULL CHECK (task_type IN (
    'discovery', 'normalisation', 'dedupe', 'matching', 'generation',
    'qa', 'eligibility', 'preparation', 'submission'
  )),
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'running', 'succeeded', 'failed', 'dead_letter', 'skipped', 'cancelled'
  )),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts > 0),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at TIMESTAMPTZ,
  lock_owner TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_automation_tasks_queue
  ON automation_tasks (status, available_at, created_at)
  WHERE status IN ('queued', 'failed');
CREATE INDEX IF NOT EXISTS idx_automation_tasks_run
  ON automation_tasks (run_id, task_type);

CREATE TABLE IF NOT EXISTS automation_locks (
  lock_key TEXT PRIMARY KEY,
  lock_owner TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS automation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  run_id UUID REFERENCES automation_runs(id) ON DELETE CASCADE,
  task_id UUID REFERENCES automation_tasks(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 120),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_automation_events_user
  ON automation_events (user_id, created_at DESC);
