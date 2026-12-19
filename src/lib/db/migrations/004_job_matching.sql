-- Phase 5: explainable job matching and user job actions.
-- Scores are derived only from verified profile data, explicit preferences, and job data.

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS matching_config JSONB NOT NULL DEFAULT
    '{"recommendedScore":65,"strongScore":80,"weights":{"skills":30,"experience":20,"responsibilities":10,"industry":5,"seniority":5,"location":10,"remote":5,"salary":10,"languages":3,"workAuthorization":2}}'::jsonb;

CREATE TABLE IF NOT EXISTS job_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  overall_score NUMERIC(5,2) NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
  skill_score NUMERIC(5,2) NOT NULL CHECK (skill_score BETWEEN 0 AND 100),
  experience_score NUMERIC(5,2) NOT NULL CHECK (experience_score BETWEEN 0 AND 100),
  location_score NUMERIC(5,2) NOT NULL CHECK (location_score BETWEEN 0 AND 100),
  salary_score NUMERIC(5,2) NOT NULL CHECK (salary_score BETWEEN 0 AND 100),
  verdict TEXT NOT NULL CHECK (verdict IN ('strong', 'moderate', 'weak')),
  factor_scores JSONB NOT NULL DEFAULT '{}'::jsonb,
  strong_areas JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_qualifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  concerns JSONB NOT NULL DEFAULT '[]'::jsonb,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  mandatory_checks JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_checks JSONB NOT NULL DEFAULT '[]'::jsonb,
  model TEXT NOT NULL DEFAULT 'deterministic-v1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, job_id)
);

CREATE TABLE IF NOT EXISTS job_user_states (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('new', 'saved', 'rejected')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_job_matches_user_score ON job_matches(user_id, overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_job_user_states_user_state ON job_user_states(user_id, state, updated_at DESC);
