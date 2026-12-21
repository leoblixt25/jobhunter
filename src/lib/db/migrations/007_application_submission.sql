-- Phase 8: approval-gated application packages, submission providers, and auditable attempts.
-- No production direct-submission connector is enabled by this migration; submission is assisted by default.

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS approval_mode TEXT NOT NULL DEFAULT 'manual'
    CHECK (approval_mode IN ('manual', 'confirmed_auto')),
  ADD COLUMN IF NOT EXISTS auto_submit_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS auto_submit_requires_individual_confirmation BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS auto_submit_max_per_day INTEGER NOT NULL DEFAULT 0
    CHECK (auto_submit_max_per_day >= 0),
  ADD COLUMN IF NOT EXISTS default_cv_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS notification_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'ready_for_review', 'approved', 'submission_pending', 'submitted',
    'submission_failed', 'needs_user_action', 'interview', 'offer', 'rejected',
    'withdrawn', 'closed'
  )),
  base_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  match_id UUID REFERENCES job_matches(id) ON DELETE SET NULL,
  notes TEXT CHECK (char_length(notes) <= 2000),
  approved_package_hash TEXT,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_applications_user_status
  ON applications (user_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS application_artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN (
    'cv', 'cover_letter', 'supporting_document', 'answer', 'package'
  )),
  source_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'archived')),
  content_hash TEXT NOT NULL,
  storage_ref TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (application_id, artifact_type, source_id, version)
);

CREATE INDEX IF NOT EXISTS idx_application_artifacts_user_app
  ON application_artifacts (user_id, application_id, artifact_type);

CREATE TABLE IF NOT EXISTS application_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  approval_type TEXT NOT NULL CHECK (approval_type IN (
    'draft_package', 'submission', 'legal_attestation'
  )),
  artifact_hash TEXT NOT NULL,
  package_hash TEXT NOT NULL,
  auto_approval BOOLEAN NOT NULL DEFAULT false,
  legal_attestation_confirmed_at TIMESTAMPTZ,
  legal_attestation_hash TEXT,
  notes TEXT CHECK (char_length(notes) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_application_approvals_lookup
  ON application_approvals (user_id, application_id, approval_type, created_at DESC);

CREATE TABLE IF NOT EXISTS submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  provider_key TEXT NOT NULL,
  connector_id TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('authorized_api', 'assisted')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN (
    'queued', 'in_progress', 'submitted', 'failed', 'needs_user_action', 'cancelled'
  )),
  idempotency_key TEXT NOT NULL UNIQUE,
  approved_package_hash TEXT NOT NULL,
  payload_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  destination_url TEXT,
  external_submission_id TEXT,
  submitted_at TIMESTAMPTZ,
  failure_code TEXT,
  failure_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at TIMESTAMPTZ,
  legal_attestation_confirmation_count INTEGER NOT NULL DEFAULT 0 CHECK (legal_attestation_confirmation_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_submissions_user_app
  ON submissions (user_id, application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_status_retry
  ON submissions (status, next_attempt_at) WHERE status IN ('queued', 'failed');

CREATE TABLE IF NOT EXISTS submission_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submission_id UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  attempt_no INTEGER NOT NULL CHECK (attempt_no > 0),
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN (
    'started', 'succeeded', 'failed', 'cancelled'
  )),
  idempotency_key TEXT NOT NULL,
  request_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  response_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (submission_id, attempt_no)
);

CREATE INDEX IF NOT EXISTS idx_submission_attempts_user
  ON submission_attempts (user_id, submission_id, attempt_no DESC);
