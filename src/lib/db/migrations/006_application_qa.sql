-- Phase 7: grounded application question answers and a reusable approved-answer library.
-- Every row is user-scoped. Answers are composed only from confirmed career facts.

CREATE TABLE IF NOT EXISTS application_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL CHECK (char_length(question_text) BETWEEN 3 AND 1000),
  question_key TEXT NOT NULL CHECK (char_length(question_key) = 64),
  category TEXT NOT NULL CHECK (category IN (
    'experience', 'skills', 'education', 'motivation', 'availability',
    'location', 'salary', 'work_authorization', 'legal', 'other'
  )),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'needs_user_input', 'approved', 'archived')),
  origin TEXT NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'user_edit', 'library')),
  version INTEGER NOT NULL CHECK (version > 0),
  parent_answer_id UUID REFERENCES application_answers(id) ON DELETE SET NULL,
  content JSONB NOT NULL,
  evidence_fact_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  rationale JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence NUMERIC(4,3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  needs_user_input BOOLEAN NOT NULL DEFAULT false,
  legal_significance BOOLEAN NOT NULL DEFAULT false,
  ai_generation_run_id UUID REFERENCES ai_generation_runs(id) ON DELETE SET NULL,
  provider TEXT,
  model TEXT,
  prompt_version TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_application_answers_version
  ON application_answers (user_id, job_id, question_key, version);
CREATE UNIQUE INDEX IF NOT EXISTS idx_application_answers_input_hash
  ON application_answers (user_id, job_id, question_key, input_hash);
CREATE INDEX IF NOT EXISTS idx_application_answers_job
  ON application_answers (user_id, job_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_application_answers_user_created
  ON application_answers (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS answer_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_key TEXT NOT NULL CHECK (char_length(question_key) = 64),
  question_text TEXT NOT NULL CHECK (char_length(question_text) BETWEEN 3 AND 1000),
  category TEXT NOT NULL CHECK (category IN (
    'experience', 'skills', 'education', 'motivation', 'availability',
    'location', 'salary', 'work_authorization', 'legal', 'other'
  )),
  answer_text TEXT NOT NULL CHECK (char_length(answer_text) BETWEEN 1 AND 2000),
  evidence_fact_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  answer_id UUID REFERENCES application_answers(id) ON DELETE SET NULL,
  use_count INTEGER NOT NULL DEFAULT 1 CHECK (use_count > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, question_key)
);

CREATE INDEX IF NOT EXISTS idx_answer_library_user_updated
  ON answer_library (user_id, updated_at DESC);
