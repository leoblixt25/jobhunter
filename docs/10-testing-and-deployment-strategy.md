# Testing & Deployment Strategy

## 1. Purpose

This document defines how JobHunter will be tested, released, and operated safely across environments. The strategy focuses on tenant isolation, background job correctness, AI quality guardrails, and reliable deployments.

## 2. Quality Goals

- Prevent cross-tenant data access.
- Ensure background jobs are idempotent and recoverable.
- Ensure AI outputs are schema-valid, grounded, and review-gated.
- Keep deployments repeatable and rollback-capable.
- Detect regressions before production.

## 3. Test Pyramid

```mermaid
flowchart TB
    E2E[E2E Tests\nCritical user journeys] --> INT[Integration Tests\nAPI + DB + workers + storage]
    INT --> UNIT[Unit Tests\nDomain logic, validators, mappers]
    UNIT --> STATIC[Static Checks\nTypeScript, lint, formatting]
```

### 3.1 Static Checks (CI, required)
- TypeScript strict typecheck (`tsc --noEmit`).
- ESLint.
- Formatting check (Prettier).
- Secret scanning.
- Dependency vulnerability scan.

### 3.2 Unit Tests
Focus on pure/domain logic:
- schema validation (Zod/input/output)
- profile/document mappers
- dedupe key generation
- schedule `next_run_at` calculation (including DST/timezones)
- state machine transitions (application/submission/run)
- idempotency guards
- AI output post-validators (evidence refs, missing-fact rules)

Tools: Vitest/Jest + TypeScript.

### 3.3 Integration Tests
Focus on module boundaries with real infrastructure where feasible:
- API route handlers with test DB.
- DB migrations and constraints.
- repository ownership scoping.
- Cloud Storage upload/download permission flows (emulator or test project).
- Cloud Tasks handler idempotency (duplicate delivery simulation).
- Genkit flow tests with mocked provider responses.

Tools: Vitest/Jest, Firebase emulators (where supported), PostgreSQL test instance.

### 3.4 End-to-End (E2E) Tests
Critical user journeys in staging-like environment:
- sign up/sign in
- create profile and upload CV
- run search and view results
- create schedule and verify run record
- generate draft and approve
- create assisted submission package
- track application status

Tools: Playwright.

### 3.5 Non-Functional Tests

**Security**
- authorization tests for every protected endpoint
- tenant isolation tests (user A cannot read/write user B resources)
- file access tests (signed URL scope/expiry)
- rate limit tests

**Reliability**
- retry/idempotency tests for workers
- duplicate task delivery tests
- partial connector failure tests

**Performance**
- API latency smoke tests
- job list pagination/load tests
- worker throughput tests for search/match batches

**AI Quality**
- golden prompt tests (fixed fixtures)
- schema validity rate checks
- fabrication guard tests (must not add unsupported facts)
- missing-fact detection tests

## 4. Test Data & Environments

| Environment | Data | Purpose |
|---|---|---|
| Local | synthetic fixtures only | developer testing |
| CI | ephemeral synthetic DB/fixtures | automated verification |
| Staging | synthetic + limited anonymized seed data | pre-prod validation |
| Production | real user data | live service |

Rules:
- Never use real user CVs in tests.
- Use synthetic CVs/jobs covering multiple languages/formats.
- Keep AI evaluation fixtures versioned in repo.

## 5. CI/CD Pipeline

### 5.1 Pull Request CI (required)

1. Install dependencies (cached).
2. Lint + format check.
3. Typecheck.
4. Unit tests.
5. Integration tests (where environment supports).
6. Build Next.js and Functions.
7. Security scans (secrets/deps).

PR cannot merge if required checks fail.

### 5.2 Main Branch / Release Pipeline

1. Run full CI.
2. Apply DB migrations to staging.
3. Deploy staging (App Hosting + Functions + Scheduler config).
4. Run E2E smoke tests against staging.
5. Manual approval gate for production.
6. Apply DB migrations to production (backward-compatible first).
7. Deploy production.
8. Run post-deploy smoke checks.
9. Monitor error rates/queues.

```mermaid
flowchart LR
    PR[Pull Request] --> CI[CI Checks]
    CI --> MAIN[Merge to main]
    MAIN --> STAGE[Deploy Staging]
    STAGE --> E2E[E2E Smoke]
    E2E --> APPROVE[Manual Approval]
    APPROVE --> MIG[Prod Migration]
    MIG --> PROD[Deploy Prod]
    PROD --> SMOKE[Post-deploy Smoke]
    SMOKE --> MON[Monitor]
```

## 6. Deployment Strategy

### 6.1 Components
- **Web app:** Firebase App Hosting.
- **Workers/internal tasks:** Firebase Cloud Functions.
- **Scheduler:** Cloud Scheduler jobs targeting internal tick endpoint.
- **DB:** PostgreSQL migrations run as controlled release step.
- **Storage/Auth:** environment-specific Firebase resources.

### 6.2 Release Principles
- **Backward-compatible migrations first:** deploy code that supports old and new schema during transition.
- **Feature flags:** gate new connectors, submission adapters, and risky AI changes.
- **Small batches:** frequent small releases over large risky drops.
- **Rollback plan:** every release has a rollback procedure.

### 6.3 Rollback
- App/Functions: roll back to previous release version.
- DB: prefer forward-fix migrations; avoid destructive down-migrations in production.
- Scheduler/tasks: pause scheduler or disable feature flag if runaway behavior occurs.
- Connectors: disable connector flag/config immediately on integration failure.

## 7. Database Migration Strategy

- Use a versioned migration tool (e.g., Prisma Migrate or Drizzle Kit) in CI/CD.
- Migrations reviewed in PR.
- No manual ad-hoc production SQL except emergency incident response (logged and reviewed).
- Migration rules:
  - additive changes first (new tables/columns/indexes)
  - backfill in background jobs
  - switch reads/writes
  - remove old columns later

## 8. Observability & Operations

### 8.1 Logging
- Structured JSON logs.
- Correlation IDs: requestId, userId, runId, taskId, submissionId.
- Redact PII/secrets.

### 8.2 Metrics
- API latency/error rates.
- Task queue depth, retries, DLQ/failure counts.
- Search run success/partial/failure rates.
- AI latency, token usage, schema-failure rate.
- Submission success/failure rates.

### 8.3 Alerts
- high 5xx rate
- task retry storm / backlog growth
- scheduler tick failures
- auth/permission anomaly spikes
- connector auth failures
- AI provider error spike

### 8.4 Runbooks
- disable connector
- pause schedules
- replay failed task safely (idempotent)
- rotate compromised credential
- handle submission stuck in pending

## 9. Security Testing Checklist (Pre-Launch)

- [ ] Auth required on all protected endpoints
- [ ] Tenant isolation verified by automated tests
- [ ] Admin endpoints role-protected
- [ ] No secrets in client bundle/build output
- [ ] Storage paths user-scoped and signed URLs short-lived
- [ ] Input validation on all APIs/tasks
- [ ] File upload type/size limits enforced
- [ ] Rate limiting enabled on expensive endpoints
- [ ] Audit events emitted for approvals/submissions
- [ ] Dependency and secret scans passing

## 10. Release Readiness Checklist

- [ ] All CI checks green
- [ ] Migrations applied to staging successfully
- [ ] E2E smoke tests pass
- [ ] Critical dashboards/alerts configured
- [ ] Backup and restore tested
- [ ] Feature flags set for launch scope
- [ ] Runbooks available
- [ ] Support/error triage process defined

## 11. Post-Launch Iteration

- Review failed runs/submissions daily.
- Review AI quality metrics and user edit feedback.
- Triage connector reliability by source.
- Run weekly security/dependency maintenance.
- Use feature flags for gradual rollout of new connectors/providers.
