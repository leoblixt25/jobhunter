# Security & Privacy Architecture

## 1. Purpose

This document defines the security and privacy controls for JobHunter. The platform handles sensitive personal data (CVs, contact details, work history, application content) and must enforce strict isolation, least privilege, and auditable AI-assisted workflows.

## 2. Security Objectives

- Protect user accounts and prevent unauthorized access.
- Enforce strict tenant isolation for all data and files.
- Keep secrets and privileged operations server-side.
- Ensure AI-assisted outputs are reviewable and traceable.
- Make background processing safe to retry without data corruption.
- Support data export/deletion and operational auditability.

## 3. Trust Boundaries

```mermaid
flowchart LR
    B[Browser / Client] -->|Firebase ID token + HTTPS| APP[Next.js App / API]
    APP -->|Verified server-side calls| DB[(PostgreSQL)]
    APP -->|Signed URLs / server SDK| ST[(Cloud Storage)]
    APP -->|Enqueue tasks| TQ[Cloud Tasks]
    TQ -->|OIDC-authenticated| FN[Cloud Functions Workers]
    FN --> AI[Genkit / AI Provider]
    FN --> EXT[Authorized External APIs]
    ADMIN[Admin] -->|Role-checked| APP
```

**Trust rules:**
- Browser is untrusted for authorization decisions.
- All authorization is enforced server-side.
- External systems are untrusted inputs; responses are validated/sanitized.
- AI outputs are untrusted drafts until validated and user-approved.

## 4. Identity & Authentication

- **Authentication provider:** Firebase Authentication.
- **Supported methods:** email/password and OAuth providers enabled in Firebase project config.
- **Token handling:** client obtains Firebase ID token; server verifies token on every protected API request.
- **Session model:** server verifies bearer token per request (or secure session cookie if adopted later). No client-side trust of user IDs.
- **Account lifecycle:** disable/delete flows revoke access and trigger data deletion workflow.

### 4.1 Authorization
- **Role model (v1):** `user`, `admin`.
- **User authorization:** resource ownership check (`user_id` from token).
- **Admin authorization:** Firebase custom claim/role checked server-side.
- **Default deny:** endpoints require explicit auth/role checks.

## 5. Tenant Data Isolation

### 5.1 Database
- Every user-owned table includes `user_id`.
- All queries are scoped by `user_id` and resource ID.
- Service-layer ownership checks are mandatory.
- Foreign keys enforce relational integrity; composite ownership checks used where appropriate.
- No shared mutable user records across tenants.

### 5.2 Storage
- Cloud Storage object paths are user-scoped: `users/{userId}/documents/{documentId}/...`
- Access via server-generated short-lived signed URLs.
- Server verifies ownership before issuing download/upload URLs.
- No public buckets for user documents.

### 5.3 Background Jobs
- Task payloads include user/resource IDs; worker re-loads and verifies ownership/state.
- No task processes data without tenant context.
- Idempotency keys prevent cross-run duplication.

## 6. Secrets & Configuration

- **Never in frontend:** AI keys, provider secrets, DB credentials, service tokens.
- **Secret storage:** Google Secret Manager / Firebase-managed secret configuration for Functions/App Hosting.
- **DB storage:** only secret references (`secret_ref`), never raw secrets.
- **Rotation:** credentials support rotation/revocation; old refs marked inactive.
- **Least privilege:** separate service accounts for app runtime, workers, scheduler.
- **Config separation:** dev/staging/prod use separate Firebase projects, DBs, buckets, secrets.

## 7. Data Protection

### 7.1 Encryption
- TLS for all network traffic.
- Encryption at rest provided by managed cloud services (Cloud SQL, Cloud Storage, Firebase).
- Optional field-level encryption can be added later for highly sensitive fields if required.

### 7.2 PII Handling
PII includes name, contact details, CV contents, employment history, education, and application answers.

Controls:
- collect minimum required data;
- mask/redact sensitive values in logs;
- avoid storing raw provider responses containing secrets;
- limit admin access to operational metadata by default.

### 7.3 Data Retention & Deletion
- User can export data and request deletion.
- Deletion workflow:
  1. mark account deleted/disabled;
  2. revoke sessions/tokens where possible;
  3. delete or anonymize DB records per policy;
  4. delete storage objects;
  5. retain minimal audit records where legally/operationally required (configurable).
- Backups follow environment retention policy; deletion requests are honored according to policy and legal requirements.

## 8. Application Security Controls

### 8.1 Input Validation
- Runtime schema validation for all API inputs and task payloads.
- File upload limits: allowed MIME types, max size, filename sanitization.
- HTML sanitization for job descriptions and any rendered rich text.

### 8.2 Output Safety
- Safe error messages (no stack traces/secrets).
- Content-Disposition/`nosniff` headers for downloads where applicable.
- Strict CORS policy (same-origin by default).

### 8.3 Rate Limiting & Abuse Prevention
- Per-user/IP rate limits for auth-sensitive and expensive endpoints.
- Quotas on AI generation, search runs, and uploads.
- Cloud Tasks backoff to prevent retry storms.

### 8.4 CSRF/Session Protections
- Bearer-token API calls from trusted frontend origin.
- If cookies are used, apply `HttpOnly`, `Secure`, `SameSite`, and CSRF tokens.
- Verify internal task endpoints using OIDC/IAM identity.

## 9. AI Security & Safety

- AI calls are server-side only.
- Prompts include strict grounding instructions.
- Outputs validated against schemas and business rules.
- Missing facts become user prompts, not fabricated content.
- Generated artifacts are drafts until user approval.
- AI run provenance stored (`ai_generation_runs`).
- Sensitive data minimized in prompts; no secrets included.
- Provider configuration chosen to align with no-training/data handling requirements where available.

## 10. External Integration Security

- Only documented, authorized APIs/feeds.
- Connector configs validated against schema.
- Per-connector credentials and least-privilege scopes.
- Timeouts, retries, and circuit-breaker/disable flags for failing connectors.
- Webhook/callback endpoints (if added) must verify signatures and be idempotent.
- Sanitize and validate all external data before storage/use.

## 11. Logging, Monitoring, and Audit

### 11.1 Logging
- Structured logs with request/run/correlation IDs.
- Log security-relevant events (auth failures, permission denials, admin actions, submission approvals).
- Do not log CV contents, raw secrets, access tokens, or unnecessary PII.

### 11.2 Audit Trail
Immutable `audit_events` for:
- profile/document changes
- AI generation runs
- approvals
- submissions/attempts
- schedule changes
- credential/connector config changes

### 11.3 Monitoring & Alerts
- Alerts for elevated 401/403/429/5xx rates.
- Alerts for task failure/retry spikes.
- Alerts for unusual export/download activity.
- Alerts for connector auth failures.

## 12. Secure Development Practices

- TypeScript strict mode.
- Dependency scanning and regular updates.
- Secrets scanning in CI.
- Code review required for auth, data access, and integration changes.
- Security tests for tenancy isolation and authorization.
- Migration review for schema changes affecting PII/audit data.

## 13. Incident Response (Baseline)

1. Detect via alerts/logs/user report.
2. Triage severity and affected scope.
3. Contain (disable connector/key, revoke credentials, block abuse).
4. Eradicate root cause.
5. Recover services and validate integrity.
6. Post-incident review: timeline, impact, corrective actions.

Runbooks should exist for: credential leak, suspicious access, data exposure, failed background job backlog, and integration misbehavior.

## 14. Privacy UX Requirements

- Clear disclosure that AI generates drafts and user review is required.
- User-visible access to generated artifacts and submission history.
- Controls for data export and account deletion.
- Settings for notifications and schedule behavior.
- Transparent indication of source and submission mode.
