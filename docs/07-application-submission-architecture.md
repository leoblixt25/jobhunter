# Application Submission Architecture

## 1. Purpose

This document defines how JobHunter prepares, approves, and submits job applications. The design prioritizes correctness, user control, auditability, and compliance with authorized integration rules.

## 2. Submission Principles

1. **Human approval by default:** no submission is sent without explicit user approval.
2. **Authorized integrations only:** direct submission uses documented provider/ATS APIs or explicitly authorized channels.
3. **No fabrication:** submitted answers/materials are generated from user-provided data and reviewed by user.
4. **Idempotent execution:** retries must not create duplicate submissions.
5. **Auditable:** every draft, approval, attempt, and outcome is recorded.
6. **Graceful fallback:** when direct submission is unavailable, produce an assisted submission package.

## 3. Submission Modes

| Mode | Description | When used | Automation level |
|---|---|---|---|
| `authorized_api` | Submit via documented, authorized ATS/provider API | Connector supports submission and credentials are configured | High (after approval) |
| `assisted` | Generate pre-filled package + checklist + destination link | No authorized direct submission available | Manual user submission |

**Future/optional mode (only if explicitly authorized):** browser-assisted flow with user confirmation. Not in MVP. Must not bypass provider controls.

## 4. Application Lifecycle

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> ready_for_review: AI/package generation complete
    ready_for_review --> approved: user approves package
    approved --> submission_pending: submission queued
    submission_pending --> submitted: provider confirms / assisted marked submitted
    submission_pending --> submission_failed: attempt failed
    submission_failed --> submission_pending: retry (new attempt)
    submitted --> interview
    submitted --> rejected
    submitted --> withdrawn
    interview --> offer
    interview --> rejected
    interview --> withdrawn
    draft --> withdrawn
    ready_for_review --> draft: user requests changes
```

Invalid transitions are rejected by the service layer.

## 5. Component Architecture

```mermaid
flowchart LR
    UI[Application UI] --> API[Applications API]
    API --> APP[Application Service]
    APP --> DB[(PostgreSQL)]
    APP --> STORE[(Cloud Storage)]
    APP --> TASKS[Cloud Tasks]
    TASKS --> W[Submission Worker]
    W --> REG[Submission Adapter Registry]
    REG --> ATS[Authorized ATS Adapter]
    REG --> ASST[Assisted Package Adapter]
    W --> AUDIT[Audit Service]
    W --> NOTIF[Notification Service]
```

## 6. Submission Adapter Interface

```ts
export interface SubmissionAdapter {
  readonly key: string;
  readonly mode: 'authorized_api' | 'assisted';
  validate(input: SubmissionRequest): Promise<ValidationResult>;
  submit(input: SubmissionRequest): Promise<SubmissionResult>;
  getStatus?(input: SubmissionStatusRequest): Promise<SubmissionStatusResult>;
  cancel?(input: SubmissionCancelRequest): Promise<SubmissionCancelResult>;
}
```

`SubmissionRequest` includes:
- submission ID and idempotency key
- application/job identifiers
- approved artifact references (CV, cover letter, answers)
- connector config/credential references
- user-approved payload snapshot

`SubmissionResult` includes:
- status (`submitted`, `pending`, `failed`)
- external submission/reference ID (if provided)
- sanitized provider response metadata
- retryability classification

## 7. Preparation Workflow

1. **Create workspace:** user selects job + base CV; system creates `application`.
2. **Collect questions:** user enters/pastes application questions (or imports from authorized source).
3. **Generate drafts:** AI creates tailored CV, cover letter, and answer drafts (async).
4. **Review:** UI shows drafts, evidence, and missing facts.
5. **Edit:** user edits content; unresolved missing facts block approval.
6. **Approve package:** user approves specific artifact versions.
7. **Choose submission mode:** authorized API (if available) or assisted package.

## 8. Direct Submission Workflow (Authorized API)

1. API validates:
   - application belongs to user;
   - package is approved;
   - connector supports submission;
   - required fields present.
2. API creates `submissions` row with `status=queued` and deterministic idempotency key.
3. API enqueues Cloud Task `submissions/execute`.
4. Worker loads submission + approved artifacts.
5. Worker calls adapter `submit()`.
6. Worker stores `submission_attempt` result and updates submission/application status.
7. Worker emits audit event and notification.

### 8.1 Idempotency Rules
- Submission idempotency key: `submission:{application_id}:{approved_package_hash}:{connector_id}`.
- If a successful submission already exists for the same key, return existing record (no duplicate send).
- Adapter should use provider idempotency features when available.
- Task retries re-read submission state before calling provider.

## 9. Assisted Submission Workflow

Used when no authorized direct integration exists or user chooses manual submission.

1. System generates an **assisted submission package**:
   - tailored CV file
   - cover letter file
   - question/answer sheet
   - checklist of required fields/documents
   - destination URL (from job record) if available
2. User reviews and approves package.
3. User submits manually on the authorized destination site.
4. User marks submission as completed in JobHunter (optional proof/reference note).
5. System records status and audit trail.

This mode avoids unauthorized automation while still reducing preparation effort.

## 10. Approval & Safety Controls

- **Default approval mode:** manual.
- **Submission gate:** API rejects submission unless `draft_package` approval exists for current artifact versions.
- **Sensitive confirmation:** UI requires explicit confirmation action (e.g., "Submit application") showing target job/company.
- **Content lock:** approved artifact versions are immutable; edits create new versions requiring re-approval.
- **Missing facts block:** questions flagged `needs_user_input` must be resolved or explicitly acknowledged by user.
- **No auto-apply to unknown forms:** system does not attempt to fill arbitrary third-party forms without an authorized integration.

## 11. Data Captured for Auditability

For each submission:
- user ID, application ID, job ID
- connector/adapter key and mode
- approved artifact IDs and versions
- idempotency key
- attempt timestamps and outcomes
- external reference ID (if any)
- sanitized error/response metadata
- actor and approval records

Audit event examples:
- `application.generated`
- `application.approved`
- `submission.queued`
- `submission.attempt_started`
- `submission.succeeded`
- `submission.failed`
- `submission.cancelled`

## 12. Failure Handling

| Failure | Behavior |
|---|---|
| Validation error | No submission created; return actionable 400 |
| Missing approval | Reject with 409/validation error |
| Connector auth error | Mark failed; notify user to reconnect/configure |
| Provider transient error | Retry via Cloud Tasks with backoff |
| Provider duplicate detected | Map to existing submission success/idempotent response |
| Unknown provider response | Mark `pending`/`failed` based on safety; require manual check |
| Assisted package generation error | Keep application in draft; allow retry |

Retries never create a new external submission when a prior attempt may have succeeded without confirmation; worker first checks local submission state and provider status (if supported).

## 13. User Experience Requirements

- Show clear status timeline (drafted, approved, queued, submitted, failed).
- Show exactly what will be submitted (files/answers).
- Show destination and mode before confirmation.
- Provide downloadable package.
- Provide retry/cancel actions when safe.
- Display human-safe error messages and next steps.

## 14. Security & Privacy

- All submission operations are tenant-scoped.
- Secrets/credentials are server-side only.
- Submission payloads stored minimally; sensitive fields redacted.
- Download URLs are short-lived and user-scoped.
- Audit logs exclude raw secrets and unnecessary PII.

## 15. Extending Submission Integrations

A new direct submission adapter may be added only when:
- provider API is documented and authorized for use;
- authentication/authorization flow is supported securely;
- idempotency strategy is defined;
- sandbox/test path exists;
- mapping from JobHunter application package to provider schema is validated.

Until then, the connector remains discovery-only and applications use assisted mode.
