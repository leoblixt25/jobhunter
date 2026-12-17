# Technical Architecture Document

## 1. Purpose

This document defines the technical architecture for JobHunter, a multi-user AI-powered job search and application SaaS built on the specified Firebase/Next.js/Genkit stack. It translates product requirements into modular services, deployment components, and implementation boundaries.

## 2. Architecture Principles

1. **Modular by domain:** Profile, Jobs, Matching, Documents, Applications, Integrations, Scheduling, and AI are separate modules with typed contracts.
2. **Server-side trust boundary:** All privileged operations (DB writes, AI calls, secret use, external integrations, scheduling) run server-side.
3. **Tenant isolation by default:** Every data access path is scoped to the authenticated `user_id`.
4. **Async for long work:** Search, extraction, matching, generation, and submission run as background jobs.
5. **Idempotent and retry-safe:** Jobs, webhooks/callback handlers, and task consumers are safe to retry.
6. **Human approval for high-impact actions:** AI-generated materials and submissions require explicit user approval by default.
7. **Provider abstraction:** AI and job/submission integrations are behind interfaces; implementations are swappable.
8. **No invented external endpoints:** Connector configs reference only documented, authorized provider APIs.

## 3. High-Level System Context

```mermaid
flowchart LR
    U[User Browser] --> WEB[Next.js App\nFirebase App Hosting]
    WEB --> AUTH[Firebase Authentication]
    WEB --> API[Next.js Route Handlers / Server Actions]
    API --> DB[(PostgreSQL\nFirebase SQL Connect / Cloud SQL)]
    API --> STORAGE[(Firebase Cloud Storage)]
    API --> TASKS[Firebase Cloud Tasks]
    SCHED[Firebase Cloud Scheduler] --> TASKS
    TASKS --> FN[Firebase Cloud Functions\nJob Workers]
    FN --> DB
    FN --> STORAGE
    FN --> AI[Genkit Flows]
    AI --> GEMINI[Gemini\n(initial provider)]
    AI --> AIP[Future AI Providers]
    FN --> CONNECTORS[Job Source Connectors]
    FN --> SUBMIT[Submission Adapters]
    CONNECTORS --> EXTJOB[Authorized Job APIs / Feeds]
    SUBMIT --> EXTATS[Authorized ATS / Submission APIs]
```

## 4. Technology Mapping

| Concern | Technology | Role |
|---|---|---|
| Web app | Next.js App Router, React, TypeScript | UI, routing, server rendering, Route Handlers |
| UI system | Tailwind CSS, shadcn/ui | Reusable accessible components and design tokens |
| Auth | Firebase Authentication | Identity, sessions, OAuth/email providers |
| Primary DB | PostgreSQL via Firebase SQL Connect | System of record for users, jobs, applications, audits |
| File storage | Firebase Cloud Storage | CV uploads, generated documents, export artifacts |
| Background execution | Firebase Cloud Functions | Task workers, integration calls, AI orchestration |
| Queueing | Firebase Cloud Tasks | Retryable async job execution with idempotency keys |
| Scheduling | Firebase Cloud Scheduler | Triggers recurring search schedules |
| AI orchestration | Google Genkit | Typed flows, prompt templates, model/provider config, observability |
| LLM | Gemini (initial) | Extraction, matching explanations, drafting |
| Hosting | Firebase App Hosting | Hosts Next.js application |
| Source control | GitHub | Repo, PRs, CI/CD workflows |

## 5. Logical Module Structure

The codebase is organized by domain module. UI components are reusable and typed; business logic lives in server-side services.

```text
/src
  /app                    # Next.js App Router pages/layouts/routes
    /(auth)
    /(dashboard)
    /api                  # Route Handlers (thin controllers)
  /components             # Reusable UI components (shadcn-based)
    /ui                   # Base shadcn components
    /common               # Shared app components (DataTable, StatusBadge, etc.)
    /profile
    /jobs
    /applications
  /modules                # Domain modules (server-first)
    /auth
    /profiles
    /documents
    /jobs
    /matching
    /applications
    /integrations
    /scheduling
    /notifications
    /ai
    /audit
  /lib                    # Shared infrastructure
    /db                   # DB client, repositories, transactions
    /storage              # Cloud Storage helpers
    /tasks                # Cloud Tasks enqueue/verify helpers
    /auth                 # Token verification, session helpers
    /errors               # Typed errors
    /validation           # Zod schemas / typed validators
    /observability        # Logging, tracing, metrics
  /types                  # Shared TypeScript types/interfaces
/functions                # Firebase Cloud Functions entrypoints/workers
/docs                     # Architecture/product docs
```

### 5.1 Module Responsibilities

| Module | Responsibility | Must not do |
|---|---|---|
| `auth` | Verify Firebase tokens, resolve user context, authorization checks | Contain business logic for jobs/applications |
| `profiles` | Profile/preferences CRUD, completeness checks | Call external job APIs |
| `documents` | CV upload metadata, extraction orchestration, document versioning | Store secrets or expose raw storage tokens to client |
| `jobs` | Search definitions, job records, dedupe, search execution orchestration | Submit applications |
| `matching` | Match scoring, explanations, feedback capture | Generate fabricated profile facts |
| `applications` | Application workspace, drafts, approvals, status tracking | Call AI providers directly (uses `ai` module) |
| `integrations` | Connector registry, credential references, external API adapters | Contain UI logic |
| `scheduling` | Schedule CRUD, next-run calculation, scheduler/task handlers | Run business logic inline in HTTP request |
| `ai` | Genkit flows, prompt versions, provider interface, guardrails | Write directly to UI; expose keys |
| `notifications` | In-app/email notifications | Send without user/tenant scoping |
| `audit` | Immutable audit events | Store sensitive secrets in event payloads |

## 6. Runtime Components

### 6.1 Web Application (Next.js on Firebase App Hosting)
- Renders authenticated dashboards and workflows.
- Uses server components for data-heavy pages where appropriate.
- Uses Route Handlers for API endpoints consumed by client components.
- Performs server-side auth verification for every protected request.
- Never contains provider secrets; uses environment/server config only.

### 6.2 API Layer (Route Handlers)
- Thin controllers: validate input, authenticate, authorize, call domain service, return typed response.
- Mutations that trigger long-running work return `202 Accepted` with a job/run ID.
- All inputs validated with shared schemas (TypeScript + runtime validation).

### 6.3 Background Workers (Cloud Functions)
- Consume Cloud Tasks for async work:
  - CV extraction
  - job search execution
  - match scoring batch
  - AI draft generation
  - submission execution
  - notification dispatch
- Each handler verifies task authenticity, validates payload, loads state, applies idempotency guard, executes, records result.

### 6.4 Scheduler
- Cloud Scheduler triggers a lightweight scheduler endpoint/function on a fixed cadence (e.g., every 5 minutes).
- The scheduler queries due `search_schedules` and enqueues `job_search_run` tasks.
- Hourly/daily/weekly/monthly are schedule definitions; execution is driven by `next_run_at` to avoid duplicate cron logic.

### 6.5 Data Stores
- **PostgreSQL:** canonical relational data, state machines, audit records.
- **Cloud Storage:** binary files (original CVs, generated PDFs/DOCX, export bundles).
- **Optional later:** vector index for semantic matching if needed; v1 can use structured matching + LLM scoring with evidence.

## 7. Key Data Flows

### 7.1 CV Upload & Extraction
1. Client requests signed/resumable upload target from server.
2. Client uploads file directly to Cloud Storage path scoped by `user_id`.
3. Client confirms upload; API creates `document` record and enqueues extraction task.
4. Worker extracts text/structure via Genkit flow, writes `document_extraction` and proposed profile fields.
5. User reviews extracted fields and applies changes to profile (explicit confirmation).

### 7.2 Recurring Job Search
1. User creates schedule (frequency, timezone, filters, connectors).
2. Scheduler finds due schedules and enqueues search run tasks with deterministic idempotency key (`schedule_id + scheduled_for`).
3. Worker calls configured connectors, normalizes results, upserts jobs by canonical dedupe key.
4. Worker enqueues match scoring for new/updated jobs.
5. User receives in-app notification/digest.

### 7.3 Application Preparation & Submission
1. User selects job and base CV.
2. API creates application workspace and enqueues draft generation.
3. AI generates tailored CV/cover letter/answers with evidence references; missing facts become user prompts.
4. User edits and approves package.
5. Submission task executes via authorized adapter; status and audit events recorded.
6. If no direct integration exists, system produces assisted submission package.

## 8. Deployment Architecture

| Environment | Purpose | Notes |
|---|---|---|
| Local | Developer workflow | Firebase emulators where feasible; local Next.js; test DB |
| Staging | Pre-production validation | Separate Firebase project, Cloud SQL instance, secrets, connector sandboxes |
| Production | Live users | Separate Firebase project, strict IAM, monitoring, backups |

**Deployment units:**
- Next.js app: Firebase App Hosting.
- Workers: Firebase Cloud Functions (grouped by domain/trigger).
- Scheduled trigger: Cloud Scheduler job(s).
- DB migrations: CI/CD-managed migration step against PostgreSQL.

## 9. Architectural Decisions (ADRs Summary)

### ADR-001: PostgreSQL as system of record
- **Decision:** Use PostgreSQL via Firebase SQL Connect for all core entities.
- **Why:** Relational integrity, constraints, transactions, auditability, and reporting fit the domain.
- **Consequence:** Requires migration discipline and typed DB layer.

### ADR-002: Next.js Route Handlers as thin BFF/API
- **Decision:** Use Route Handlers for user-facing APIs; keep domain logic in modules/services.
- **Why:** Clear trust boundary, easy auth enforcement, reusable services from workers.
- **Consequence:** No business logic in UI components or ad-hoc route code.

### ADR-003: Cloud Tasks for async work
- **Decision:** All long-running/external-call work runs via Cloud Tasks + Cloud Functions.
- **Why:** Retry control, backoff, idempotency, and isolation from request latency.
- **Consequence:** State machines and job status tracking are required.

### ADR-004: `next_run_at` scheduling model
- **Decision:** Store schedules and compute `next_run_at`; Cloud Scheduler polls due work.
- **Why:** Supports hourly/daily/weekly/monthly uniformly and simplifies pause/resume/timezone handling.
- **Consequence:** Requires deterministic due-selection and idempotency keys.

### ADR-005: Genkit provider abstraction
- **Decision:** All AI calls go through Genkit flows behind an `AIProvider` interface.
- **Why:** Enables Gemini-first with future provider swaps and centralizes guardrails/observability.
- **Consequence:** Slight upfront design cost; avoids vendor lock-in in business logic.

### ADR-006: Connector/adapter pattern for jobs and submissions
- **Decision:** External systems integrated via typed connectors/adapters with config-driven enablement.
- **Why:** External APIs vary and change; core domain must remain stable.
- **Consequence:** No hardcoded external endpoints; integrations are explicit and testable.

### ADR-007: Human approval by default
- **Decision:** Draft generation and submission are separate steps; submission requires approval.
- **Why:** Prevents inaccurate or unintended applications and supports trust/compliance.
- **Consequence:** Additional UX states, but safer operation.

### ADR-008: Audit-first state transitions
- **Decision:** Important state changes emit audit events (generation, approval, submission, schedule runs).
- **Why:** Debuggability, compliance, and user trust.
- **Consequence:** More storage, but essential for production support.

## 10. Cross-Cutting Concerns

- **Validation:** Shared Zod schemas for API input/output and worker payloads.
- **Error handling:** Typed errors mapped to safe API responses; no secret/internal leak.
- **Observability:** Structured logs with correlation IDs (`request_id`, `run_id`, `user_id`).
- **Configuration:** Environment variables for non-secret config; secret manager for secrets.
- **Feature flags:** Connector and risky feature enablement via config.
- **Rate limiting:** Per-user and per-IP limits on expensive endpoints.

## 11. Risks & Open Decisions

- **Firebase SQL Connect maturity/ ergonomics:** Confirm local dev and migration workflow for the chosen Firebase SQL Connect/Postgres setup; abstract DB access behind repository layer.
- **Direct submission availability:** Depends on authorized ATS/provider APIs; assisted mode is the default fallback.
- **Document generation format:** MVP can generate structured PDF/DOCX via server-side renderer; final library choice decided in implementation phase.
- **Semantic ranking:** Start with structured + LLM-assisted scoring; add vector search only if scale/quality requires it.
