# Development Phases

## 1. Purpose

This document defines a phased implementation plan for JobHunter. The plan prioritizes a secure foundation, then core user value (profile → search → match → draft → submit), then operational hardening.

## 2. Delivery Principles

- Build vertical slices that are usable end-to-end.
- Establish security and tenancy before feature expansion.
- Ship assisted submission early; add direct integrations incrementally.
- Keep modules/interfaces stable as features grow.
- Add observability and tests in the same phase as features.

## 3. Phase Overview

| Phase | Name | Outcome |
|---|---|---|
| 0 | Foundations | Repo, CI, environments, architecture skeleton |
| 1 | Auth & Tenant-Safe Core | Secure sign-in and user-scoped data model |
| 2 | Profile & CV Management | Users can onboard and manage professional data |
| 3 | Job Discovery & Scheduling | Manual + recurring job searches with normalized results |
| 4 | Matching & AI Drafting | Grounded match explanations and application drafts |
| 5 | Application Submission & Tracking | Approval-gated submissions and status tracking |
| 6 | Hardening & Launch | Security, performance, observability, beta/production launch |

## 4. Phase Details

### Phase 0 — Foundations (Week 1-2)

**Goals**
- Create a production-ready baseline.

**Work**
- Initialize Next.js App Router + TypeScript + Tailwind + shadcn/ui.
- Set up Firebase project structure (dev/staging/prod).
- Configure Firebase Auth, App Hosting, Cloud Functions, Cloud Tasks, Cloud Scheduler.
- Provision PostgreSQL (Firebase SQL Connect / Cloud SQL) and migration tooling.
- Define environment config and secret management approach.
- Create module skeleton (`profiles`, `documents`, `jobs`, `matching`, `applications`, `integrations`, `scheduling`, `ai`, `audit`).
- Set up GitHub repo, branch protection, CI checks.

**Deliverables**
- Running app shell.
- DB migration pipeline.
- CI pipeline (lint/typecheck/test/build).
- Base observability/logging conventions.

**Exit criteria**
- Authenticated "hello" page works in dev.
- CI passes on PR.
- DB migration applies/rolls forward cleanly.

---

### Phase 1 — Auth & Tenant-Safe Core (Week 2-3)

**Goals**
- Secure multi-user access and data isolation.

**Work**
- Firebase Auth integration (sign up/in/out).
- Server-side token verification middleware/helpers.
- `users` bootstrap on first login.
- Role model (`user`, `admin`) and admin guard.
- Base API conventions (validation, errors, request IDs).
- Audit event service.
- Tenant-scoping utilities and tests.

**Deliverables**
- `/me` endpoint and profile bootstrap.
- Protected dashboard layout.
- Audit events for auth/account actions.

**Exit criteria**
- Cross-tenant access tests pass.
- Unauthorized requests rejected.
- User can create and access only own data.

---

### Phase 2 — Profile & CV Management (Week 3-5)

**Goals**
- Enable onboarding and profile data capture.

**Work**
- Profile/preferences CRUD UI and API.
- CV upload flow (signed URL) to Cloud Storage.
- Document metadata records.
- CV extraction worker + Genkit flow.
- Extraction review/apply-to-profile flow.
- Profile snapshotting.

**Deliverables**
- Profile editor.
- CV upload/list/download.
- Extraction review screen with "apply" action.

**Exit criteria**
- User can upload CV and review extracted fields.
- No automatic profile overwrite without confirmation.
- Files are user-scoped and inaccessible across tenants.

---

### Phase 3 — Job Discovery & Scheduling (Week 5-7)

**Goals**
- Deliver job discovery and recurring searches.

**Work**
- Job source registry and connector framework.
- Manual import/assisted URL connector (safe default).
- Saved search CRUD.
- Search run execution worker (Cloud Tasks).
- Job normalization/dedupe/upsert.
- Schedule CRUD and scheduler tick handler.
- In-app notifications for run results.

**Deliverables**
- Search UI and saved searches.
- Schedule UI (hourly/daily/weekly/monthly).
- Run history and job list.

**Exit criteria**
- Manual and scheduled runs execute idempotently.
- Duplicate jobs are deduped.
- Failed connector does not corrupt existing data.

---

### Phase 4 — Matching & AI Drafting (Week 7-9)

**Goals**
- Provide grounded AI assistance.

**Work**
- Match scoring flow and worker.
- Match explanation UI (strengths/gaps/evidence).
- Application workspace creation.
- Tailored CV/cover letter/question-answer generation flows.
- Artifact versioning and storage.
- Missing-fact prompts and edit/approve UX.
- AI run provenance and cost/latency logging.

**Deliverables**
- Job match score + explanation.
- Draft generation for CV/cover letter/answers.
- Approval workflow for draft package.

**Exit criteria**
- Generated outputs include evidence/missing-fact handling.
- User can edit and approve drafts.
- AI runs are traceable in DB.

---

### Phase 5 — Application Submission & Tracking (Week 9-11)

**Goals**
- Complete the application workflow safely.

**Work**
- Submission domain model and state machine.
- Assisted submission package generator.
- Authorized API submission adapter interface + first adapter (if credentials available).
- Submission worker with idempotency and retries.
- Application tracker UI (statuses, timeline, notes).
- Notifications for submission outcomes.

**Deliverables**
- Assisted submission package flow.
- Approval-gated submission execution.
- Application tracking dashboard.

**Exit criteria**
- No submission occurs without approval.
- Retry does not duplicate submission.
- Status and audit trail are visible to user.

---

### Phase 6 — Hardening & Launch (Week 11-13)

**Goals**
- Make the system production-ready.

**Work**
- Security review and penetration-test checklist.
- Performance tuning (indexes, pagination, caching where safe).
- Rate limiting and quota enforcement.
- Backup/restore verification.
- Data export/deletion workflows.
- SLOs, dashboards, alerts, runbooks.
- Beta rollout and feedback loop.

**Deliverables**
- Production readiness checklist.
- Monitoring dashboards and alerts.
- Launch runbook.

**Exit criteria**
- Critical security tests pass.
- Backup restore tested.
- Error budgets/SLOs defined and monitored.

## 5. Cross-Phase Workstreams

- **Security:** tenancy tests, secret scanning, dependency updates every phase.
- **QA:** unit/integration/e2e tests added per feature.
- **UX:** reusable shadcn components and consistent status patterns.
- **Compliance:** audit/provenance from day one.
- **Documentation:** update docs when interfaces/contracts change.

## 6. Team/Ownership Suggestion (Modular)

| Area | Ownership |
|---|---|
| Web app/UI | Frontend engineer |
| API/domain services | Backend engineer |
| DB/migrations | Backend engineer |
| AI flows/evaluation | AI engineer + backend |
| Integrations/connectors | Backend/integration engineer |
| Infra/CI/CD/observability | Platform/DevOps engineer |
| QA/security | QA + security reviewer |

Small team can combine roles, but module boundaries should remain.

## 7. MVP Definition

MVP is complete when a user can:
1. sign up and create profile;
2. upload CV and confirm extracted data;
3. run and schedule job searches;
4. see match scores/explanations;
5. generate and edit tailored CV/cover letter/answers;
6. approve and submit via assisted package (and authorized API where configured);
7. track application status with audit history.

## 8. Post-MVP Backlog

- Additional authorized source/submission connectors.
- Browser-assisted flows only where explicitly authorized.
- Semantic/vector search optimization.
- Feedback-driven ranking improvements.
- Team/coach collaboration features.
- Billing/subscription plans.
- Advanced analytics and A/B evaluation of prompt versions.
