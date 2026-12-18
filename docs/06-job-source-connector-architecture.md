# Job Source Connector Architecture

## 1. Purpose

This document defines how JobHunter discovers jobs from external sources using authorized, documented integrations. The architecture supports multiple source types, recurring searches, normalization, deduplication, and safe operation without inventing or relying on undocumented endpoints.

## 2. Core Rules

1. **No invented endpoints:** connectors use only documented endpoints from official provider documentation or operator-supplied authorized configurations.
2. **Authorized integrations only:** credentials/tokens are used only where the user or system is authorized.
3. **Config-driven connectors:** endpoint paths, auth method, and limits are defined in connector configuration, not hardcoded in domain logic.
4. **Resilient ingestion:** connector failures are isolated; one source failure does not fail the whole platform.
5. **Idempotent runs:** search runs and job upserts are safe to retry.
6. **Respect provider terms:** rate limits, pagination, and usage constraints are enforced per connector.

## 3. Connector Model

### 3.1 Connector Types

| Type | Description | Use case |
|---|---|---|
| `authorized_api` | Documented API provided by a job board/ATS/partner | Primary production integration |
| `authorized_feed` | Documented feed/RSS/Atom export provided by source | Low-complexity ingestion where available |
| `manual_import` | User uploads/pastes job data or URL metadata | Fallback when no API access |
| `assisted_url` | User provides a job URL; system extracts publicly visible job details the user is authorized to view | Manual/assisted discovery |

**Not supported by default:** unauthorized scraping, bypassing bot protections, or undocumented private endpoints.

### 3.2 Connector Interface

```ts
export interface JobSourceConnector {
  readonly key: string;
  readonly type: 'authorized_api' | 'authorized_feed' | 'manual_import' | 'assisted_url';
  validateConfig(config: unknown): ValidationResult;
  healthCheck(ctx: ConnectorContext): Promise<HealthCheckResult>;
  search(ctx: ConnectorContext, input: JobSearchInput): Promise<JobSearchResult>;
  fetchJobDetails?(ctx: ConnectorContext, input: JobDetailsInput): Promise<NormalizedJob | null>;
}
```

Supporting types (conceptual):
- `ConnectorContext`: user/system identity, connector config, secret references, rate limiter, logger, correlation IDs.
- `JobSearchInput`: query, filters, pagination cursor, time window, limit.
- `JobSearchResult`: normalized jobs, next cursor, source stats, warnings.
- `NormalizedJob`: canonical job fields + source metadata.

### 3.3 Connector Registry

- `JobSourceRegistry` maps `job_source.key` to implementation.
- Registry is code-defined; enabled instances are DB-configured.
- Admins/users can enable only connectors they are authorized to configure.
- Feature flags can disable a connector globally.

## 4. Configuration & Secrets

### 4.1 Connector Config (DB, non-secret)
Stored in `job_source_connectors.config` (validated by schema):

- source name/label
- base URL (for documented API/feed provided by operator)
- workspace/board identifier (if applicable)
- allowed filters/mappings
- pagination settings
- rate limit policy
- enabled/disabled

### 4.2 Secrets (Secret Manager)
Stored as references in `credential_ref` / `integration_credentials.secret_ref`:

- API keys
- OAuth client secrets/tokens
- webhook signing secrets

Rules:
- never store raw secrets in DB;
- never return secrets to client;
- rotate/revoke supported.

## 5. Search Execution Flow

```mermaid
sequenceDiagram
    participant U as User
    participant API as API
    participant DB as PostgreSQL
    participant Q as Cloud Tasks
    participant W as Worker
    participant C as Connector
    participant S as External Source

    U->>API: Run search / schedule due
    API->>DB: Create job_search_run (queued, idempotency_key)
    API->>Q: Enqueue execute task
    Q->>W: Execute run
    W->>DB: Mark running (idempotent)
    W->>C: search(input, cursor)
    C->>S: Authorized documented request
    S-->>C: Results
    C-->>W: Normalized jobs + next cursor
    W->>DB: Upsert jobs + run results
    W->>DB: Mark succeeded/partial/failed + stats
    W->>Q: Enqueue match tasks for new jobs
```

## 6. Normalization & Deduplication

### 6.1 Normalization
Each connector maps source-specific fields to canonical schema:

- title, company, location, remote mode, employment type
- description text (sanitized)
- salary (when explicitly provided)
- posted/expiry timestamps
- source URL/apply URL
- source identifiers

Normalization rules:
- trim/clean whitespace and HTML;
- preserve original payload in `raw_payload` (sanitized);
- do not infer missing salary or qualifications.

### 6.2 Dedupe Strategy
`jobs.dedupe_key` is a stable hash derived from:
1. source key + source external ID (preferred), else
2. canonical source URL, else
3. normalized company + title + location + posted date fallback.

Upsert behavior:
- if dedupe key exists: update `last_seen_at`, refresh mutable fields, keep provenance.
- if new: insert job and mark `is_new_for_user` for run results.

## 7. Scheduling Model

### 7.1 Supported Frequencies
- `hourly`
- `daily`
- `weekly`
- `monthly`

### 7.2 Execution
- Schedules store `frequency`, `timezone`, `config`, `next_run_at`, `status`.
- Cloud Scheduler invokes `/internal/tasks/scheduler/tick` every 5 minutes.
- Tick selects due schedules (`status=active AND next_run_at <= now()`), creates runs, enqueues tasks, computes next `next_run_at`.
- `next_run_at` computation is timezone-aware and DST-safe.

### 7.3 Idempotency
- Scheduled run idempotency key: `schedule:{schedule_id}:scheduled_for:{timestamp}`.
- Manual run idempotency key: `manual:{search_id}:{client_or_server_key}`.
- Duplicate task deliveries are no-ops if run/result already recorded.

## 8. Pagination, Rate Limits, and Backoff

- Connectors must implement source-specific pagination according to provider docs.
- Per-connector rate limiter (token bucket/in-memory + persisted counters as needed).
- Respect HTTP 429/Retry-After when provided by authorized APIs.
- Cloud Tasks retries with exponential backoff for transient failures.
- Hard cap on pages/items per run to control cost.

## 9. Error Handling

| Error type | Handling |
|---|---|
| Config/validation error | Fail before enqueue or mark run failed; actionable message |
| Auth/permission error | Mark connector `error`; require credential/config update |
| Rate limited | Retry with backoff; partial results allowed |
| Transient network/5xx | Retry task/idempotent step |
| Schema/normalization error | Skip bad record, log warning, continue run |
| Provider unavailable | Mark run partial/failed; no data corruption |

Run stats include counts for fetched, normalized, inserted, updated, skipped, errors.

## 10. Security & Compliance

- Use only documented, authorized endpoints.
- Store minimum required data from source responses.
- Sanitize HTML descriptions before storage/rendering.
- Do not store credentials in logs or payload snapshots.
- Tenant-scope run results and user search definitions.
- Provide source attribution (source name + URL) in UI.

## 11. Extending with a New Connector

1. Confirm provider documentation and authorization terms.
2. Add source definition (`job_sources`) with config schema.
3. Implement connector class behind `JobSourceConnector` interface.
4. Add normalization mapping and tests (fixtures from authorized sandbox/sample).
5. Configure secrets/rate limits.
6. Enable in staging behind feature flag.
7. Monitor run success, error rate, and dedupe quality before production rollout.

## 12. Initial Connector Strategy (Practical)

For MVP, prioritize connectors that are easiest to authorize and operate:

- **Manual import / assisted URL** (no external API dependency, user-provided data).
- **System-configured authorized API connectors** for sources where the operator has documented API access and credentials.
- **ATS board connectors** can be added when official API documentation and access are available for the specific tenant/source configuration.

The platform ships with the connector framework and safe defaults; specific third-party connectors are enabled per environment based on verified documentation and credentials.

## 13. Implemented Phase 4 adapters

All adapters implement `JobSourceProvider` (`searchJobs`, `getJobDetails`, `normaliseJob`, `getApplicationUrl`, `checkJobStatus`) and perform read-only, documented requests. They never scrape HTML career pages, bypass CAPTCHAs/2FA, or use undocumented private endpoints.

| Provider | Documented endpoint used | Configuration | Credentials / permissions | Limits |
|---|---|---|---|---|
| `greenhouse` | `GET https://boards-api.greenhouse.io/v1/boards/{boardToken}/jobs?content=true` and `/jobs/{id}` | Public board token, optional display employer name | No API key; the board must be publicly readable and the user must be authorised to view it | Per-source interval, request timeout, retry cap, bounded pages |
| `lever` | `GET https://api.lever.co/v0/postings/{company}?mode=json` and `/{id}` | Public company key, optional display employer name | No API key; postings must be publicly readable and the user must be authorised to view them | Per-source interval, request timeout, retry cap, bounded pages |
| `manual_feed` | User-supplied `https://` JSON feed URL | Feed URL, optional default employer | No credentials are stored by the adapter; the user confirms they are authorised to read the feed | HTTPS only, redirect-following disabled, same limits as above |

Operational rules:

- Source configuration is stored per user in `job_sources`; secrets are never stored there.
- Server-side env controls: `JOB_SOURCE_TIMEOUT_MS`, `JOB_SOURCE_MIN_INTERVAL_MS`, `JOB_SOURCE_MAX_RETRIES`, `JOB_SOURCE_MAX_EXPIRY_CHECKS`, and `JOB_SOURCE_MAX_PAGES`.
- HTTP 429/5xx responses are retried with bounded backoff; `Retry-After` is honoured when numeric.
- Each search run is recorded in `job_discovery_runs`; one failing source does not fail other sources.
- Jobs are deduplicated per user by a hash of source ID, source identifier, and canonical application URL.
- Status checks use `getJobDetails` or the feed itself. A 404/absence marks a job `expired`; explicit closed marks are preserved.
- Original application URLs remain visible with source attribution; no application is submitted by these adapters.

