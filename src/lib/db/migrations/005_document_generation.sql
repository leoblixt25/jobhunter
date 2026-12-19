-- Phase 6: Genkit-assisted document generation with traceable, versioned drafts.
-- Generated claims are composed only from confirmed career facts. Exports are user-scoped.

CREATE TABLE IF NOT EXISTS generated_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN (
    'summary', 'cv', 'cover_letter', 'skills', 'improved_descriptions'
  )),
  language TEXT NOT NULL CHECK (language IN ('en', 'es')),
  template_id TEXT NOT NULL CHECK (template_id IN ('standard', 'concise')),
  version INTEGER NOT NULL CHECK (version > 0),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'archived')),
  origin TEXT NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'user_edit')),
  parent_generation_id UUID REFERENCES generated_documents(id) ON DELETE SET NULL,
  content JSONB NOT NULL,
  source_fact_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_facts JSONB NOT NULL DEFAULT '[]'::jsonb,
  ai_generation_run_id UUID REFERENCES ai_generation_runs(id) ON DELETE SET NULL,
  provider TEXT,
  model TEXT,
  prompt_version TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  unverified_edits BOOLEAN NOT NULL DEFAULT false,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_generated_documents_version
  ON generated_documents (user_id, job_id, artifact_type, language, template_id, version);
CREATE UNIQUE INDEX IF NOT EXISTS idx_generated_documents_input_hash
  ON generated_documents (user_id, job_id, artifact_type, language, template_id, input_hash);
CREATE INDEX IF NOT EXISTS idx_generated_documents_user_created
  ON generated_documents (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_generated_documents_job
  ON generated_documents (user_id, job_id, artifact_type, created_at DESC);

CREATE TABLE IF NOT EXISTS generated_document_exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  generation_id UUID NOT NULL REFERENCES generated_documents(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('pdf', 'docx')),
  content_hash TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, generation_id, format, content_hash)
);

CREATE INDEX IF NOT EXISTS idx_generated_exports_user_generation
  ON generated_document_exports (user_id, generation_id, format, created_at DESC);
