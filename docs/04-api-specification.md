# API Endpoint Specification

## 1. Overview

This document defines the user-facing HTTP API for JobHunter. APIs are implemented as Next.js Route Handlers (`/app/api/...`) and act as thin controllers. Domain logic resides in server-side modules.

Internal/background endpoints (Cloud Functions / Cloud Tasks handlers) are also specified but are not public browser APIs.

## 2. Conventions

- **Base path:** `/api/v1`
- **Format:** JSON (`application/json`) unless file upload/download.
- **Auth:** Firebase ID token in `Authorization: Bearer <token>` for protected endpoints.
- **Tenant scope:** User identity is derived from verified token; `user_id` is never accepted from client as authority.
- **Validation:** All request bodies/query params validated server-side (shared schemas).
- **Timestamps:** ISO 8601 UTC.
- **IDs:** UUIDs.
- **Pagination:** cursor-based (`limit`, `cursor`) for lists.
- **Idempotency:** Mutating endpoints that create side effects accept `Idempotency-Key` header where noted.
- **Long-running work:** returns `202 Accepted` with a run/resource ID.

### 2.1 Standard Response Envelope

Success:
```json
{
  "data": {},
  "meta": { "requestId": "..." }
}
```

List success:
```json
{
  "data": [],
  "meta": { "requestId": "...", "nextCursor": "...", "hasMore": true }
}
```

Error:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-safe message",
    "details": []
  },
  "meta": { "requestId": "..." }
}
```

### 2.2 Common Error Codes

- `UNAUTHORIZED` (401)
- `FORBIDDEN` (403)
- `NOT_FOUND` (404)
- `VALIDATION_ERROR` (400)
- `CONFLICT` (409)
- `RATE_LIMITED` (429)
- `INTERNAL_ERROR` (500)
- `EXTERNAL_INTEGRATION_ERROR` (502, sanitized)

## 3. Auth & Session

Firebase Auth handles sign-in/sign-up on the client SDK. The backend verifies tokens.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/me` | User | Get current user profile/bootstrap state |
| POST | `/api/v1/me/session` | User | Optional session bootstrap (creates user row on first login) |
| DELETE | `/api/v1/me` | User | Request account deletion (enqueues deletion workflow) |
| GET | `/api/v1/me/export` | User | Request/export user data package |

**GET `/api/v1/me` response (example fields):** user, profile completeness, preferences summary, feature flags.

## 4. Profile & Preferences

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/profile` | User | Get profile |
| PUT | `/api/v1/profile` | User | Create/update profile (full validated payload) |
| PATCH | `/api/v1/profile` | User | Partial profile update |
| GET | `/api/v1/profile/preferences` | User | Get preferences |
| PUT | `/api/v1/profile/preferences` | User | Update preferences |
| GET | `/api/v1/profile/snapshots` | User | List profile snapshots (provenance) |

**Profile payload (shape):**
```json
{
  "headline": "string",
  "summary": "string",
  "locationText": "string",
  "countryCode": "SE",
  "linkedinUrl": "https://...",
  "portfolioUrl": "https://...",
  "workExperience": [{ "company": "", "title": "", "startDate": "", "endDate": null, "description": "", "achievements": [] }],
  "education": [],
  "skills": [],
  "certifications": [],
  "languages": []
}
```

## 5. Documents (CVs & Generated Files)

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/documents/upload-url` | User | Create signed/resumable upload target for CV |
| POST | `/api/v1/documents` | User | Confirm upload and create document record |
| GET | `/api/v1/documents` | User | List documents (filters: kind, status) |
| GET | `/api/v1/documents/:documentId` | User | Get document metadata |
| GET | `/api/v1/documents/:documentId/download-url` | User | Get short-lived download URL |
| POST | `/api/v1/documents/:documentId/extract` | User | Enqueue CV extraction |
| GET | `/api/v1/documents/:documentId/extraction` | User | Get latest extraction result |
| POST | `/api/v1/documents/:documentId/extraction/apply` | User | Apply reviewed extraction to profile |
| DELETE | `/api/v1/documents/:documentId` | User | Soft-delete document (and storage cleanup task) |

**POST `/upload-url` request:**
```json
{ "fileName": "cv.pdf", "mimeType": "application/pdf", "sizeBytes": 123456, "kind": "cv_upload" }
```
**Response:** upload URL/fields, storage path, expiresAt.

**POST `/documents` request:**
```json
{ "storagePath": "users/{uid}/documents/...", "fileName": "cv.pdf", "mimeType": "application/pdf", "sizeBytes": 123456, "kind": "cv_upload", "sha256": "..." }
```

## 6. Job Sources & Connectors

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/job-sources` | User | List available/enabled job source types |
| GET | `/api/v1/connectors` | User | List user's configured connectors |
| POST | `/api/v1/connectors` | User | Create connector config |
| PATCH | `/api/v1/connectors/:connectorId` | User | Update connector config |
| POST | `/api/v1/connectors/:connectorId/test` | User | Test connector (authorized, server-side) |
| DELETE | `/api/v1/connectors/:connectorId` | User | Disable/remove connector |

**Notes:** Credential secrets are handled via server-side secret references; API never returns raw secrets.

## 7. Job Searches, Schedules, and Runs

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/job-searches` | User | Create saved search |
| GET | `/api/v1/job-searches` | User | List saved searches |
| GET | `/api/v1/job-searches/:searchId` | User | Get search definition |
| PATCH | `/api/v1/job-searches/:searchId` | User | Update search |
| DELETE | `/api/v1/job-searches/:searchId` | User | Delete search |
| POST | `/api/v1/job-searches/:searchId/run` | User | Run search now (async, 202) |
| GET | `/api/v1/job-searches/:searchId/runs` | User | List runs for search |
| GET | `/api/v1/job-search-runs/:runId` | User | Get run status/stats |

**POST `/job-searches` request:**
```json
{
  "name": "Backend roles Stockholm",
  "query": "backend engineer",
  "filters": {
    "locations": ["Stockholm"],
    "remoteMode": "hybrid",
    "employmentTypes": ["full_time"],
    "keywords": ["typescript", "node"],
    "excludedKeywords": ["internship"]
  },
  "connectorIds": ["uuid"]
}
```

### 7.1 Schedules

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/job-searches/:searchId/schedules` | User | Create recurring schedule |
| GET | `/api/v1/schedules` | User | List schedules |
| GET | `/api/v1/schedules/:scheduleId` | User | Get schedule |
| PATCH | `/api/v1/schedules/:scheduleId` | User | Update/pause/resume schedule |
| DELETE | `/api/v1/schedules/:scheduleId` | User | Delete schedule |

**Create schedule request:**
```json
{
  "frequency": "daily",
  "timezone": "Europe/Stockholm",
  "config": { "hour": 8, "minute": 0 },
  "status": "active"
}
```
Supported `frequency`: `hourly`, `daily`, `weekly`, `monthly`.

## 8. Jobs & Matching

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/jobs` | User | List discovered jobs (filters: searchId, runId, matchMin, status, saved) |
| GET | `/api/v1/jobs/:jobId` | User | Get job detail + latest match |
| POST | `/api/v1/jobs/:jobId/match` | User | Enqueue match evaluation for job |
| POST | `/api/v1/jobs/:jobId/feedback` | User | Submit relevance feedback |
| POST | `/api/v1/jobs/:jobId/save` | User | Save/bookmark job |
| POST | `/api/v1/jobs/:jobId/hide` | User | Hide/not relevant |

**Match response (async result shape):**
```json
{
  "score": 82,
  "verdict": "strong",
  "strengths": [{ "claim": "5+ years TypeScript", "evidence": ["profile.workExperience[0]"] }],
  "gaps": [{ "requirement": "Kubernetes", "severity": "medium" }],
  "missingData": ["Salary expectation not set"],
  "explanation": "..."
}
```

## 9. Applications

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/applications` | User | Create application workspace for a job |
| GET | `/api/v1/applications` | User | List applications (filters: status) |
| GET | `/api/v1/applications/:applicationId` | User | Get application detail |
| PATCH | `/api/v1/applications/:applicationId` | User | Update notes/status (allowed transitions only) |
| POST | `/api/v1/applications/:applicationId/generate` | User | Enqueue AI draft generation (202) |
| GET | `/api/v1/applications/:applicationId/artifacts` | User | List artifacts/versions |
| GET | `/api/v1/applications/:applicationId/questions` | User | List application questions/answers |
| PATCH | `/api/v1/applications/:applicationId/questions/:questionId` | User | Edit answer / mark resolved |
| POST | `/api/v1/applications/:applicationId/approve` | User | Approve draft package or submission |
| POST | `/api/v1/applications/:applicationId/submissions` | User | Create/enqueue submission (requires approval) |
| GET | `/api/v1/applications/:applicationId/submissions` | User | List submissions/attempts |

**POST `/api/v1/applications` request:**
```json
{ "jobId": "uuid", "baseDocumentId": "uuid" }
```

**POST `/generate` request:**
```json
{
  "targets": ["tailored_cv", "cover_letter", "answers"],
  "options": { "tone": "professional", "language": "en" },
  "questions": [{ "questionText": "Why do you want this role?" }]
}
```

**POST `/approve` request:**
```json
{ "approvalType": "draft_package", "artifactIds": ["uuid"], "notes": "Reviewed" }
```

## 10. Notifications

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/notifications` | User | List notifications |
| POST | `/api/v1/notifications/:notificationId/read` | User | Mark as read |
| POST | `/api/v1/notifications/read-all` | User | Mark all read |

## 11. Internal / Worker Endpoints (Server-to-Server)

These endpoints are invoked by Cloud Scheduler or Cloud Tasks, not by browsers. They require service authentication (OIDC token from Cloud Tasks/Scheduler / IAM) and are not publicly usable.

| Method | Path | Caller | Description |
|---|---|---|---|
| POST | `/internal/tasks/scheduler/tick` | Cloud Scheduler | Find due schedules and enqueue search runs |
| POST | `/internal/tasks/search-runs/execute` | Cloud Tasks | Execute job search run |
| POST | `/internal/tasks/extractions/execute` | Cloud Tasks | Execute CV extraction |
| POST | `/internal/tasks/matches/execute` | Cloud Tasks | Execute match scoring |
| POST | `/internal/tasks/generations/execute` | Cloud Tasks | Execute AI draft generation |
| POST | `/internal/tasks/submissions/execute` | Cloud Tasks | Execute submission attempt |
| POST | `/internal/tasks/notifications/dispatch` | Cloud Tasks | Dispatch notifications |

**Internal payload requirements:** task name/id, idempotency key, user_id, resource ID, attempt metadata. Handlers must be idempotent.

## 12. Admin Endpoints (Restricted)

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/v1/admin/job-sources` | Admin role | List/manage source definitions |
| PATCH | `/api/v1/admin/job-sources/:id` | Admin role | Enable/disable source |
| GET | `/api/v1/admin/health` | Admin role | System health/queue metrics |
| GET | `/api/v1/admin/runs` | Admin role | Operational run metrics (no document contents) |

Admin access requires verified Firebase custom claim/role and server-side authorization.

## 13. API Security Rules

- Verify Firebase ID token on every protected request.
- Resolve user from token; ignore client-supplied user IDs for authorization.
- Enforce resource ownership (`resource.user_id === current_user.id`) in service layer.
- Use `Idempotency-Key` for create/run/submit operations.
- Rate limit expensive endpoints (search run, generation, extraction).
- Return sanitized errors; never expose stack traces, secrets, or provider raw errors.
- Log request ID and actor ID; do not log PII/document contents.

## 14. Versioning & Compatibility

- URI versioning (`/api/v1`).
- Backward-compatible additive changes within v1.
- Breaking changes require `/api/v2` and migration window.
- Webhook/internal task payloads include `schemaVersion`.
