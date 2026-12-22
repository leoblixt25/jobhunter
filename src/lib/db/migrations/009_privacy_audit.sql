-- Phase 10: user-visible audit history, data export/deletion requests, and retention settings.
-- The audit table was introduced in 001, so this migration extends it instead of recreating it.
-- A pseudonymous subject hash allows a minimal trail to survive account deletion.

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS data_retention_days INTEGER NOT NULL DEFAULT 365
    CHECK (data_retention_days BETWEEN 30 AND 3650),
  ADD COLUMN IF NOT EXISTS ai_raw_data_retention_days INTEGER NOT NULL DEFAULT 30
    CHECK (ai_raw_data_retention_days BETWEEN 1 AND 365);

ALTER TABLE audit_events
  ADD COLUMN IF NOT EXISTS subject_hash TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS entity_id_text TEXT;

CREATE INDEX IF NOT EXISTS idx_audit_events_subject
  ON audit_events (subject_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS user_deletion_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject_hash TEXT NOT NULL CHECK (char_length(subject_hash) = 64),
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'completed', 'cancelled')),
  confirmation_phrase TEXT NOT NULL CHECK (confirmation_phrase = 'DELETE MY DATA'),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_deletion_requests_user
  ON user_deletion_requests (user_id, requested_at DESC);

CREATE TABLE IF NOT EXISTS data_export_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'ready', 'expired', 'failed')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_export_requests_user
  ON data_export_requests (user_id, requested_at DESC);
