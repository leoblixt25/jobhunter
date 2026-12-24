# Production Readiness & Security Checklist

## 1. Purpose

This is the Phase 10 operational readiness checklist for JobHunter. It complements [08-security-and-privacy-architecture.md](./08-security-and-privacy-architecture.md) and [10-testing-and-deployment-strategy.md](./10-testing-and-deployment-strategy.md).

**Current decision: NO-GO for production.** Local verification passed at commit `32264f6`, but deployment and production enablement blockers remain open (Section 2).

## 2. Current status

| Area | Status | Evidence / note |
|---|---|---|
| Phases 1–10 local verification | **PASS** | `format`, `format:check`, `lint`, `typecheck`, `npm test` (98 tests / 19 files), `build`, E2E (7 passed) at `32264f6`. See [13-final-test-report.md](./13-final-test-report.md). |
| Cloud Firestore database + Admin secrets | **BLOCKED** | `jobhunter-583de` Firestore is reachable but currently has 0 collections; Admin secrets must be configured on the Worker. `firestore.rules` remains deny-all for direct clients. |
| Valid `GEMINI_API_KEY` | **BLOCKED** | No valid production key has been confirmed. |
| Cloudflare Workers (Free) runtime + secrets (Firebase Spark) | **BLOCKED** | Spark cannot run App Hosting/Functions/Cloud Run; Cloudflare account/env vars, Firestore Admin secrets, and Firebase authorized domain are not configured. |
| Real authorized submission connector | **BLOCKED** | No real authorized ATS/provider submission connector is configured; default is assisted mode only. |
| Deployment | **NOT PERFORMED** | No dev/staging/prod rollout has been executed by this work. |

## 3. Production readiness gates

Status values: **PASS** (verified), **PARTIAL** (unit/local only), **NOT VERIFIED**, **BLOCKED**.

### 3.1 Identity, access, and tenancy

| ID | Requirement | Evidence required | Current |
|---|---|---|---|
| A-01 | Firebase Auth enabled per environment; email verification enforced on protected APIs | Project config + auth tests | PARTIAL (local tests only) |
| A-02 | Server verifies ID/session on every protected route; no client-derived user ID trusted | Route audit + auth tests | PARTIAL |
| A-03 | `user`, `admin` roles enforced server-side; default deny | Role/permission tests | PARTIAL |
| A-04 | Every user-owned query is scoped by `user_id` with ownership checks | Repository tests + code review | PARTIAL |
| A-05 | Cross-tenant access tests pass for profiles, documents, jobs, applications, submissions | Live/integration test report | NOT VERIFIED |
| A-06 | Storage objects use `users/{userId}/...`; signed URLs are short-lived and ownership-checked | Storage rule test + signed URL expiry test | NOT VERIFIED |

### 3.2 Input, API, and application security

| ID | Requirement | Evidence required | Current |
|---|---|---|---|
| S-01 | Zod/runtime validation on all API inputs and task payloads | Route audit + tests | PARTIAL |
| S-02 | File type, size, magic-byte, and filename/path validation enforced | Upload tests | PARTIAL (local tests) |
| S-03 | Sanitization for job descriptions and rendered rich text | Review + tests | PARTIAL |
| S-04 | Safe errors: no stack traces, secrets, or PII in responses | Error-path smoke test | NOT VERIFIED |
| S-05 | Rate limits/quotas on auth-sensitive, AI, search, upload, and submission endpoints | Load/abuse test report | NOT VERIFIED |
| S-06 | Internal task endpoints protected by OIDC/IAM or internal token | Handler tests + config review | NOT VERIFIED |
| S-07 | No secrets in client bundle/build output | Build artifact scan | NOT VERIFIED (must be checked before release) |

### 3.3 Secrets and environment isolation

| ID | Requirement | Evidence required | Current |
|---|---|---|---|
| C-01 | Separate Firebase projects, Firestore databases, buckets, and secrets for dev/staging/prod | Project inventory | BLOCKED (only `jobhunter-583de` is configured in repo defaults) |
| C-02 | Server-only secrets stored as Cloudflare Worker secrets | Secret inventory | BLOCKED |
| C-03 | Public `NEXT_PUBLIC_*` values reviewed; no server secret prefixed `NEXT_PUBLIC_` | Bundle scan | NOT VERIFIED |
| C-04 | Least-privilege service accounts for app, workers, scheduler | IAM review | NOT VERIFIED |
| C-05 | Rotation/revocation procedure tested | Rotation drill | NOT VERIFIED |

### 3.4 AI safety and data minimization

| ID | Requirement | Evidence required | Current |
|---|---|---|---|
| AI-01 | AI calls are server-side only; provider key never sent to browser | Code + bundle scan | PARTIAL |
| AI-02 | Prompts use minimum necessary, user-approved facts; no raw secrets | Prompt fixture review | PARTIAL |
| AI-03 | Input/character/fact caps from `.env.example` are applied | Config review + tests | PARTIAL |
| AI-04 | Outputs schema-validated, grounded, and review-gated | Grounding tests | PARTIAL (unit tests passed) |
| AI-05 | Missing facts become user prompts; no fabricated facts | Grounding tests | PARTIAL |
| AI-06 | `ai_generation_runs` provenance recorded | Integration check | NOT VERIFIED |
| AI-07 | Provider data-retention/no-training posture confirmed for the chosen plan | Provider documentation + configuration | NOT VERIFIED |
| AI-08 | Valid server-side `GEMINI_API_KEY` available and smoke-tested | Secret reference + AI smoke test | BLOCKED |

### 3.5 Data lifecycle and privacy UX

| ID | Requirement | Evidence required | Current |
|---|---|---|---|
| D-01 | Full user data export available (profile, documents metadata/artifacts, jobs, applications, drafts, submissions, audit metadata) | Export test | PARTIAL (`/api/privacy/export` implemented user-scoped; live DB/storage drill not verified) |
| D-02 | Account deletion request workflow implemented and tested | Deletion drill | PARTIAL (`/api/privacy/deletion` + internal `/api/privacy/process-deletions` implemented; live drill not verified) |
| D-03 | Deletion revokes sessions/tokens, removes DB rows and storage objects, preserves only allowed minimal audit records | Deletion drill + audit review | NOT VERIFIED |
| D-04 | Retention policy approved per environment and applied to backups | Policy + config | NOT VERIFIED |
| D-05 | User-visible disclosure that AI drafts require review | UI review | PARTIAL |
| D-06 | No real user CVs used in tests or fixtures | Fixture audit | PASS (synthetic fixture in `tests/fixtures/`) |

### 3.6 Integrations and submissions

| ID | Requirement | Evidence required | Current |
|---|---|---|---|
| I-01 | Job sources use documented, authorized endpoints only | Connector registry review | PARTIAL (Greenhouse/Lever/feed adapters tested with mocks) |
| I-02 | Direct submissions use `authorized_api` only with real documented provider authorization | Provider docs + credentials | BLOCKED |
| I-03 | Assisted mode never posts on behalf of the user | Provider tests + UI copy | PARTIAL |
| I-04 | `mock` submission provider never used outside local/test | Config review | NOT VERIFIED |
| I-05 | Connector disable flag, timeout, retry limit, and circuit-breaker are configured | Runbook + config | PARTIAL |

### 3.7 Operations

| ID | Requirement | Evidence required | Current |
|---|---|---|---|
| O-01 | Structured logs with `requestId`, `userId`, `runId`, `taskId`, `submissionId`; PII/secrets redacted | Log sample | NOT VERIFIED |
| O-02 | Dashboards for 5xx, latency, task backlog/retries, AI usage/errors, submissions | Dashboard links | NOT VERIFIED |
| O-03 | Alerts for 401/403/429/5xx spikes, task backlog, scheduler failures, connector auth failures | Alert config | NOT VERIFIED |
| O-04 | Spending/budget alerts for GCP and AI provider configured | Budget alert config | NOT VERIFIED |
| O-05 | Backup and restore tested in staging | Restore drill report | NOT VERIFIED |
| O-06 | Runbooks available: credential leak, suspicious access, data exposure, queue backlog, connector failure, stuck submission | Runbook links | PARTIAL (deployment/rollback in [12](./12-deployment-runbook.md)) |

## 4. Data export, deletion, and retention policy

### 4.1 Export

Before launch, provide a full account export that includes user-owned profile/preferences, documents metadata and generated artifacts, career facts, jobs/discovery runs, applications, drafts/answers, submissions, and safe audit metadata. Exports must be generated server-side, ownership-checked, audit-logged, and delivered through short-lived signed URLs. Never include provider secrets, internal tokens, or other tenants' data.

Current implementation provides both document generation export (`/api/document-generations/{generationId}/export`) and a user-scoped account export (`/api/privacy/export`) with retention settings (`/api/privacy/retention`) and a user-visible privacy panel. A live database/storage export drill has not yet been run, so D-01 remains PARTIAL.

### 4.2 Deletion workflow (required)

1. Mark account disabled/deleted and revoke sessions/tokens where possible.
2. Delete or anonymize user-owned Cloud Firestore subcollections under `users/{uid}` per the approved policy.
3. Delete user-scoped Cloud Storage objects.
4. Emit an audit event with operator/system context and no PII payload.
5. Retain only legally/operationally required minimal records.
6. Confirm backup purge behavior: backups expire on their configured schedule; do not claim immediate deletion from immutable backups unless a restore-and-purge procedure is executed and recorded.

### 4.3 Retention (proposed; must be approved and configured)

| Data class | Proposed retention | Notes |
|---|---|---|
| Active account data | Life of account | User can export/delete records. |
| Deleted account DB/storage records | 30 days after request | Configurable; shorter where legally required. |
| Minimal security/audit metadata | 12 months | No CV contents or raw secrets in audit payloads. |
| DB and storage backups | 30 days | Deletion requests propagate as backups age out. |
| AI run provenance | 12 months | Store metadata/cost/latency, not unnecessary prompt PII. |

## 5. AI data minimization rules

- Send only approved career facts and the minimum job context needed for each Genkit flow.
- Apply configured caps (`AI_MAX_INPUT_CHARS`, `AI_GENERATION_MAX_FACTS`, `AI_QA_MAX_FACTS`, timeouts) before provider calls.
- Never place API keys, DB credentials, tokens, or unrelated user data in prompts.
- Redact sensitive values in logs and audit events; never log CV contents or raw provider payloads containing secrets.
- Validate outputs against schemas and evidence references; discard unsupported claims and prompt the user for missing facts.
- Keep generated content as drafts until the user edits/approves.
- Confirm the provider plan's no-training/data-handling terms and record the decision before enabling production traffic.

## 6. Go / no-go sign-off

Production release requires all blockers below to be closed and evidence attached in [13-final-test-report.md](./13-final-test-report.md):

1. Cloud Firestore `(default)` database created in `jobhunter-583de` with Admin secrets set on the Worker; `firestore.rules` remains deny-all for direct clients.
2. Valid `GEMINI_API_KEY` confirmed server-side; AI smoke test passed.
3. Cloudflare Worker deployed with all public vars/server secrets set, Storage bucket provisioned, and the Workers domain added to Firebase Auth authorized domains (Firebase stays on Spark).
4. Real authorized submission connector configured if `authorized_api` mode is enabled; otherwise keep assisted mode only.
5. Deployment performed through the documented pipeline and post-deploy smoke tests passed.

| Role | Name | Decision | Date |
|---|---|---|---|
| Engineering lead |  | GO / NO-GO |  |
| Security/privacy reviewer |  | GO / NO-GO |  |
| Operations/DevOps |  | GO / NO-GO |  |
