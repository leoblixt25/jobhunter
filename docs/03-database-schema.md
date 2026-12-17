# Database Schema & Entity Relationships

## 1. Overview

PostgreSQL (via Firebase SQL Connect / Cloud SQL) is the system of record. The schema is multi-tenant: every user-owned table includes `user_id` and is queried by `user_id` + primary key. Background jobs use idempotency keys and state machines.

**Conventions**
- Primary keys: `id` UUID (`gen_random_uuid()`).
- Timestamps: `created_at`, `updated_at` (`timestamptz`, UTC).
- Soft delete: only where needed (`deleted_at`); most records are immutable/audited.
- Enums: PostgreSQL enums or checked text values (finalized in migration).
- JSON: `jsonb` for flexible, validated payloads (preferences, normalized source payloads, evidence).
- Tenancy: `user_id` references `users.id` for all user-owned data.

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    users ||--|| profiles : has
    users ||--o{ user_preferences : has
    users ||--o{ documents : owns
    users ||--o{ document_extractions : owns
    users ||--o{ job_searches : owns
    users ||--o{ search_schedules : owns
    users ||--o{ job_search_runs : owns
    users ||--o{ job_matches : owns
    users ||--o{ applications : owns
    users ||--o{ application_artifacts : owns
    users ||--o{ submissions : owns
    users ||--o{ notifications : owns
    users ||--o{ audit_events : owns
    users ||--o{ integration_credentials : owns

    documents ||--o{ document_extractions : produces
    documents ||--o{ application_artifacts : used_as_base

    job_sources ||--o{ job_source_connectors : configures
    job_sources ||--o{ jobs : provides
    job_searches ||--o{ search_schedules : schedules
    job_searches ||--o{ job_search_runs : executes
    job_search_runs ||--o{ job_search_run_results : finds
    jobs ||--o{ job_search_run_results : appears_in
    jobs ||--o{ job_matches : scored_as
    jobs ||--o{ applications : targets

    applications ||--o{ application_questions : has
    applications ||--o{ application_artifacts : contains
    applications ||--o{ application_approvals : reviewed_by
    applications ||--o{ submissions : submits
    submissions ||--o{ submission_attempts : retries
```

## 3. Core Tables

### 3.1 `users`
Represents an authenticated platform user (linked to Firebase Auth).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | Internal user ID |
| firebase_uid | text | UNIQUE, NOT NULL | Firebase Auth UID |
| email | citext | UNIQUE, NOT NULL | Normalized email |
| display_name | text | NULL | |
| photo_url | text | NULL | |
| status | text | NOT NULL, default `active` | `active`, `disabled`, `deleted` |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |
| deleted_at | timestamptz | NULL | Account deletion marker |

Indexes: unique `firebase_uid`, unique `email`.

### 3.2 `profiles`
Canonical professional profile (one primary profile per user in v1).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), UNIQUE, NOT NULL | 1:1 in v1 |
| headline | text | NULL | |
| summary | text | NULL | |
| phone | text | NULL | PII |
| location_text | text | NULL | |
| country_code | char(2) | NULL | ISO code |
| linkedin_url | text | NULL | |
| portfolio_url | text | NULL | |
| work_experience | jsonb | NOT NULL default `[]` | Validated array of roles |
| education | jsonb | NOT NULL default `[]` | |
| skills | jsonb | NOT NULL default `[]` | |
| certifications | jsonb | NOT NULL default `[]` | |
| languages | jsonb | NOT NULL default `[]` | |
| completeness_score | smallint | NOT NULL default 0 | 0-100 |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: unique `user_id`.

### 3.3 `user_preferences`
Job search and application preferences.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), UNIQUE, NOT NULL | |
| desired_titles | jsonb | NOT NULL default `[]` | |
| desired_locations | jsonb | NOT NULL default `[]` | |
| remote_mode | text | NULL | `remote`, `hybrid`, `onsite`, `any` |
| employment_types | jsonb | NOT NULL default `[]` | |
| salary_min | numeric(12,2) | NULL | |
| salary_max | numeric(12,2) | NULL | |
| salary_currency | char(3) | NULL | |
| excluded_companies | jsonb | NOT NULL default `[]` | |
| excluded_keywords | jsonb | NOT NULL default `[]` | |
| default_cv_document_id | uuid | FK documents(id), NULL | |
| approval_mode | text | NOT NULL default `manual` | `manual` only in v1 |
| notification_settings | jsonb | NOT NULL default `{}` | |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

## 4. Document Tables

### 4.1 `documents`
Metadata for uploaded/generated files.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | Tenant scope |
| kind | text | NOT NULL | `cv_upload`, `cv_tailored`, `cover_letter`, `application_package`, `other` |
| source | text | NOT NULL | `user_upload`, `ai_generated` |
| file_name | text | NOT NULL | |
| mime_type | text | NOT NULL | |
| size_bytes | bigint | NOT NULL | |
| storage_path | text | NOT NULL | User-scoped path |
| sha256 | text | NULL | Integrity/dedupe |
| base_document_id | uuid | FK documents(id), NULL | For tailored docs |
| job_id | uuid | FK jobs(id), NULL | For tailored docs |
| application_id | uuid | FK applications(id), NULL | |
| generation_run_id | uuid | FK ai_generation_runs(id), NULL | |
| status | text | NOT NULL | `uploaded`, `processing`, `ready`, `failed`, `deleted` |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |
| deleted_at | timestamptz | NULL | |

Indexes: `(user_id, created_at desc)`, `(user_id, kind)`, unique `(user_id, sha256)` where not null.

### 4.2 `document_extractions`
Structured extraction results from a CV/document.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| document_id | uuid | FK documents(id), NOT NULL | |
| ai_generation_run_id | uuid | FK ai_generation_runs(id), NULL | |
| status | text | NOT NULL | `pending`, `completed`, `failed`, `needs_review`, `applied` |
| extracted_profile | jsonb | NOT NULL default `{}` | Proposed structured data |
| confidence | jsonb | NOT NULL default `{}` | Field-level confidence metadata |
| warnings | jsonb | NOT NULL default `[]` | |
| raw_text_storage_path | text | NULL | Optional extracted text artifact |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: `(user_id, document_id, created_at desc)`.

## 5. Job & Search Tables

### 5.1 `job_sources`
Registry of supported source types/connectors (system-level).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| key | text | UNIQUE, NOT NULL | e.g. `greenhouse_public_board` |
| name | text | NOT NULL | |
| type | text | NOT NULL | `authorized_api`, `feed`, `manual_import`, `assisted` |
| is_enabled | boolean | NOT NULL default false | |
| config_schema | jsonb | NOT NULL default `{}` | JSON schema for config |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

### 5.2 `job_source_connectors`
User- or system-configured connector instances.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NULL | NULL = system connector |
| job_source_id | uuid | FK job_sources(id), NOT NULL | |
| name | text | NOT NULL | |
| config | jsonb | NOT NULL default `{}` | Non-secret config |
| credential_ref | text | NULL | Secret manager reference, never raw secret |
| status | text | NOT NULL | `active`, `disabled`, `error` |
| last_health_check_at | timestamptz | NULL | |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: `(user_id, status)`, `(job_source_id)`.

### 5.3 `job_searches`
Saved search definition.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| name | text | NOT NULL | |
| query | text | NULL | |
| filters | jsonb | NOT NULL default `{}` | Location, remote, salary, etc. |
| connector_ids | jsonb | NOT NULL default `[]` | Selected connector IDs |
| is_saved | boolean | NOT NULL default true | |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: `(user_id, created_at desc)`.

### 5.4 `search_schedules`
Recurring schedule for a saved search.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| job_search_id | uuid | FK job_searches(id), NOT NULL | |
| frequency | text | NOT NULL | `hourly`, `daily`, `weekly`, `monthly` |
| timezone | text | NOT NULL | IANA timezone |
| next_run_at | timestamptz | NOT NULL | |
| last_run_at | timestamptz | NULL | |
| status | text | NOT NULL default `active` | `active`, `paused`, `deleted` |
| config | jsonb | NOT NULL default `{}` | Hour/day-of-week/day-of-month options |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: `(status, next_run_at)` for due selection, `(user_id, status)`.

### 5.5 `job_search_runs`
Execution record for a search (manual or scheduled).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| job_search_id | uuid | FK job_searches(id), NOT NULL | |
| schedule_id | uuid | FK search_schedules(id), NULL | |
| trigger_type | text | NOT NULL | `manual`, `schedule` |
| scheduled_for | timestamptz | NULL | For scheduled runs |
| status | text | NOT NULL | `queued`, `running`, `succeeded`, `failed`, `partial` |
| idempotency_key | text | UNIQUE, NOT NULL | Dedupe/retry safety |
| started_at | timestamptz | NULL | |
| finished_at | timestamptz | NULL | |
| stats | jsonb | NOT NULL default `{}` | counts: found/new/updated/errors |
| error_message | text | NULL | Safe summary |
| created_at | timestamptz | NOT NULL | |

Indexes: `(user_id, created_at desc)`, `(schedule_id, scheduled_for)`.

### 5.6 `jobs`
Normalized job listing.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| job_source_id | uuid | FK job_sources(id), NULL | |
| external_id | text | NULL | Source-native ID |
| source_url | text | NULL | Canonical source URL |
| apply_url | text | NULL | Authorized application URL if provided |
| dedupe_key | text | UNIQUE, NOT NULL | Hash of normalized source identity |
| company_name | text | NULL | |
| title | text | NOT NULL | |
| location_text | text | NULL | |
| remote_mode | text | NULL | |
| employment_type | text | NULL | |
| description_text | text | NULL | Normalized text |
| description_html_sanitized | text | NULL | Optional sanitized HTML |
| salary_min | numeric(12,2) | NULL | |
| salary_max | numeric(12,2) | NULL | |
| salary_currency | char(3) | NULL | |
| posted_at | timestamptz | NULL | |
| expires_at | timestamptz | NULL | |
| raw_payload | jsonb | NOT NULL default `{}` | Source payload (non-secret) |
| normalized_payload | jsonb | NOT NULL default `{}` | |
| status | text | NOT NULL default `active` | `active`, `stale`, `closed`, `removed` |
| first_seen_at | timestamptz | NOT NULL | |
| last_seen_at | timestamptz | NOT NULL | |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: unique `dedupe_key`, `(title)`, `(company_name)`, `(last_seen_at desc)`, GIN on searchable JSON/text as needed.

### 5.7 `job_search_run_results`
Join table: which jobs were found by which run for which user.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | Tenant scope |
| job_search_run_id | uuid | FK job_search_runs(id), NOT NULL | |
| job_id | uuid | FK jobs(id), NOT NULL | |
| is_new_for_user | boolean | NOT NULL default false | |
| created_at | timestamptz | NOT NULL | |

Indexes: unique `(job_search_run_id, job_id)`, `(user_id, job_id)`.

## 6. Matching & Application Tables

### 6.1 `job_matches`
Match evaluation for a user-job pair.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| job_id | uuid | FK jobs(id), NOT NULL | |
| profile_snapshot_id | uuid | FK profile_snapshots(id), NULL | |
| score | numeric(5,2) | NOT NULL | 0-100 |
| verdict | text | NOT NULL | `strong`, `moderate`, `weak` |
| strengths | jsonb | NOT NULL default `[]` | Evidence-backed |
| gaps | jsonb | NOT NULL default `[]` | |
| missing_data | jsonb | NOT NULL default `[]` | Requires user input |
| explanation | text | NULL | |
| ai_generation_run_id | uuid | FK ai_generation_runs(id), NULL | |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: unique `(user_id, job_id, profile_snapshot_id)` (or latest-match policy), `(user_id, score desc)`.

### 6.2 `applications`
Application workspace/state.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| job_id | uuid | FK jobs(id), NOT NULL | |
| status | text | NOT NULL | `draft`, `ready_for_review`, `approved`, `submission_pending`, `submitted`, `submission_failed`, `interview`, `offer`, `rejected`, `withdrawn` |
| base_document_id | uuid | FK documents(id), NULL | Base CV |
| match_id | uuid | FK job_matches(id), NULL | |
| notes | text | NULL | |
| submitted_at | timestamptz | NULL | |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

Indexes: unique `(user_id, job_id)` (v1 one workspace per job/user), `(user_id, status)`.

### 6.3 `application_questions`
Questions and drafted answers for an application.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| application_id | uuid | FK applications(id), NOT NULL | |
| question_text | text | NOT NULL | |
| answer_draft | text | NULL | |
| answer_final | text | NULL | |
| needs_user_input | boolean | NOT NULL default false | |
| missing_facts | jsonb | NOT NULL default `[]` | |
| evidence_refs | jsonb | NOT NULL default `[]` | References to profile/CV facts |
| status | text | NOT NULL default `draft` | `draft`, `approved` |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

### 6.4 `application_artifacts`
Generated or attached artifacts for an application.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| application_id | uuid | FK applications(id), NOT NULL | |
| document_id | uuid | FK documents(id), NULL | |
| type | text | NOT NULL | `tailored_cv`, `cover_letter`, `answer_set`, `submission_package` |
| version | integer | NOT NULL | |
| status | text | NOT NULL | `draft`, `approved`, `superseded` |
| metadata | jsonb | NOT NULL default `{}` | |
| created_at | timestamptz | NOT NULL | |

Indexes: unique `(application_id, type, version)`.

### 6.5 `application_approvals`
Explicit user approval records.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| application_id | uuid | FK applications(id), NOT NULL | |
| artifact_id | uuid | FK application_artifacts(id), NULL | |
| approved_by_user_id | uuid | FK users(id), NOT NULL | |
| approval_type | text | NOT NULL | `draft_package`, `submission` |
| notes | text | NULL | |
| created_at | timestamptz | NOT NULL | |

## 7. Submission & Integration Tables

### 7.1 `submissions`
Logical submission record.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| application_id | uuid | FK applications(id), NOT NULL | |
| connector_id | uuid | FK job_source_connectors(id), NULL | |
| mode | text | NOT NULL | `authorized_api`, `assisted` |
| status | text | NOT NULL | `pending_approval`, `queued`, `in_progress`, `submitted`, `failed`, `cancelled` |
| idempotency_key | text | UNIQUE, NOT NULL | Prevent double-submit |
| external_submission_id | text | NULL | Provider reference |
| submitted_at | timestamptz | NULL | |
| failure_reason | text | NULL | Safe message |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

### 7.2 `submission_attempts`
Retryable execution attempts.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| submission_id | uuid | FK submissions(id), NOT NULL | |
| attempt_no | integer | NOT NULL | |
| status | text | NOT NULL | `queued`, `running`, `succeeded`, `failed` |
| request_payload_ref | text | NULL | Storage ref if needed |
| response_payload | jsonb | NOT NULL default `{}` | Sanitized |
| error_code | text | NULL | |
| error_message | text | NULL | |
| started_at | timestamptz | NULL | |
| finished_at | timestamptz | NULL | |
| created_at | timestamptz | NOT NULL | |

Indexes: unique `(submission_id, attempt_no)`.

### 7.3 `integration_credentials`
References to secrets managed outside the DB.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NULL | Null for system credential |
| provider_key | text | NOT NULL | |
| secret_ref | text | NOT NULL | Secret Manager reference |
| scopes | jsonb | NOT NULL default `[]` | |
| status | text | NOT NULL | `active`, `revoked`, `expired` |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

**Rule:** Never store raw OAuth tokens/API keys in plaintext DB columns.

## 8. AI, Notification, and Audit Tables

### 8.1 `ai_generation_runs`
Tracks every AI operation for provenance and debugging.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| flow_name | text | NOT NULL | Genkit flow name |
| purpose | text | NOT NULL | `cv_extraction`, `match`, `cover_letter`, etc. |
| provider | text | NOT NULL | `gemini`, etc. |
| model | text | NOT NULL | |
| prompt_version | text | NOT NULL | |
| input_refs | jsonb | NOT NULL default `[]` | IDs/paths, not raw secrets |
| output_ref | text | NULL | |
| status | text | NOT NULL | `queued`, `running`, `succeeded`, `failed` |
| token_usage | jsonb | NOT NULL default `{}` | |
| cost_estimate | numeric(12,6) | NULL | |
| error_message | text | NULL | |
| created_at | timestamptz | NOT NULL | |
| updated_at | timestamptz | NOT NULL | |

### 8.2 `notifications`
In-app notifications.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| type | text | NOT NULL | `new_matches`, `search_failed`, `submission_status`, etc. |
| title | text | NOT NULL | |
| body | text | NOT NULL | |
| data | jsonb | NOT NULL default `{}` | |
| read_at | timestamptz | NULL | |
| created_at | timestamptz | NOT NULL | |

### 8.3 `audit_events`
Immutable audit trail.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NULL | Null for system events |
| actor_type | text | NOT NULL | `user`, `system`, `admin` |
| actor_id | text | NULL | |
| event_type | text | NOT NULL | e.g. `application.approved` |
| entity_type | text | NOT NULL | |
| entity_id | uuid | NULL | |
| payload | jsonb | NOT NULL default `{}` | Sanitized, no secrets |
| ip_hash | text | NULL | Optional |
| created_at | timestamptz | NOT NULL | |

Indexes: `(user_id, created_at desc)`, `(entity_type, entity_id)`.

### 8.4 `profile_snapshots` (optional but recommended)
Immutable profile snapshot used for match/generation provenance.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| id | uuid | PK | |
| user_id | uuid | FK users(id), NOT NULL | |
| profile_id | uuid | FK profiles(id), NOT NULL | |
| snapshot | jsonb | NOT NULL | |
| source | text | NOT NULL | `manual_edit`, `cv_extraction_applied` |
| created_at | timestamptz | NOT NULL | |

## 9. Integrity, Tenancy, and Idempotency Rules

- **Tenant isolation:** every query includes `user_id` for user-owned tables. Service layer enforces this; DB foreign keys reinforce ownership.
- **Ownership constraints:** composite FK patterns (or service-level checks) ensure child rows belong to the same `user_id` as parent rows.
- **Idempotency:** unique `idempotency_key` on `job_search_runs`, `submissions`, and task-execution tables.
- **State machines:** status transitions validated in service layer; invalid transitions rejected.
- **Dedupe:** `jobs.dedupe_key` unique; run-result join unique per run/job.
- **No secrets in DB:** only secret references.
- **PII minimization:** store only required profile fields; support deletion/export.

## 10. Suggested Migration Order

1. users/profiles/preferences
2. documents/extractions
3. job sources/connectors/jobs
4. searches/schedules/runs/results
5. matches/applications/artifacts/approvals
6. submissions/attempts/credentials
7. ai_generation_runs/notifications/audit/profile_snapshots
