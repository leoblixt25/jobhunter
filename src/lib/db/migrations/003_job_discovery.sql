-- Phase 4: authorised job source connectors and normalised job storage.
-- Every row is scoped by user_id; repositories enforce ownership.

CREATE TABLE IF NOT EXISTS job_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('greenhouse', 'lever', 'manual_feed')),
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 160),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT true,
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id UUID NOT NULL REFERENCES job_sources(id) ON DELETE CASCADE,
  source_identifier TEXT NOT NULL,
  dedupe_key TEXT NOT NULL,
  title TEXT NOT NULL,
  employer TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  responsibilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  location TEXT,
  remote_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (remote_status IN ('remote', 'hybrid', 'onsite', 'unknown')),
  salary_min NUMERIC(14,2),
  salary_max NUMERIC(14,2),
  salary_currency TEXT,
  salary_period TEXT,
  salary_text TEXT,
  employment_type TEXT,
  experience_level TEXT,
  experience_years NUMERIC(6,2),
  industry TEXT,
  posted_at TEXT,
  application_deadline TEXT,
  application_url TEXT NOT NULL,
  source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'expired', 'closed', 'unknown')),
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedupe_key)
);

CREATE TABLE IF NOT EXISTS job_discovery_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id UUID REFERENCES job_sources(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
  jobs_found INTEGER NOT NULL DEFAULT 0,
  jobs_new INTEGER NOT NULL DEFAULT 0,
  jobs_updated INTEGER NOT NULL DEFAULT 0,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_job_sources_user ON job_sources(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_user_status ON jobs(user_id, status, posted_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_source ON jobs(user_id, source_id);
CREATE INDEX IF NOT EXISTS idx_jobs_user_employer ON jobs(user_id, employer);
CREATE INDEX IF NOT EXISTS idx_discovery_runs_user ON job_discovery_runs(user_id, started_at DESC);
