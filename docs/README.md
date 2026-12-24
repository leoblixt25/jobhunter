# JobHunter Architecture & Planning Docs

This folder contains the initial product and architecture documents for JobHunter, a production-grade, multi-user AI-powered job search and application SaaS platform.

> **Implementation addendum:** Docs 01–10 record the original PostgreSQL/App Hosting design. The shipped app uses **Cloud Firestore** (via Firebase Admin) as the system of record, **Firebase Auth + Storage**, and **Cloudflare Workers (Free)** via `@opennextjs/cloudflare` while keeping Firebase on Spark. The logical collection layout mirrors `src/lib/db/migrations/001`–`009`; see [12-deployment-runbook.md](./12-deployment-runbook.md), [11-production-readiness.md](./11-production-readiness.md), and [13-final-test-report.md](./13-final-test-report.md) for current state.

## Documents

1. [Product Requirements Document](./01-product-requirements-document.md)
2. [Technical Architecture](./02-technical-architecture.md)
3. [Database Schema & Entity Relationships](./03-database-schema.md)
4. [API Endpoint Specification](./04-api-specification.md)
5. [AI Workflow Architecture](./05-ai-workflow-architecture.md)
6. [Job Source Connector Architecture](./06-job-source-connector-architecture.md)
7. [Application Submission Architecture](./07-application-submission-architecture.md)
8. [Security & Privacy Architecture](./08-security-and-privacy-architecture.md)
9. [Development Phases](./09-development-phases.md)
10. [Testing & Deployment Strategy](./10-testing-and-deployment-strategy.md)

## Scope of this deliverable

- Documentation only (no application code).
- Stack aligned to: Next.js App Router, React, TypeScript, Tailwind CSS, shadcn/ui, Firebase Auth, Firebase SQL Connect (PostgreSQL), Cloud Storage, Cloud Functions, Cloud Tasks, Cloud Scheduler, Genkit, Gemini (interchangeable provider), GitHub, Firebase App Hosting.
- External integrations are designed as **authorized, documented, config-driven connectors**. No external API endpoints are invented in these docs.

## Key architectural decisions (summary)

- **Modular domain services:** profile, documents, jobs, matching, applications, integrations, scheduling, AI, notifications, audit.
- **PostgreSQL as system of record:** relational integrity for users, jobs, applications, approvals, and audit trails.
- **Async worker model:** Cloud Tasks + Cloud Functions for extraction, search runs, matching, generation, and submissions.
- **`next_run_at` scheduling:** supports hourly/daily/weekly/monthly recurring searches with idempotent execution.
- **AI provider abstraction:** Genkit flows behind a provider interface (Gemini first, swappable later).
- **Grounded AI outputs:** no fabrication; missing facts become user prompts; drafts require human review.
- **Submission safety:** approval-gated, idempotent submissions; assisted mode fallback when direct authorized integration is unavailable.
- **Security by default:** server-side secrets, tenant-scoped data access, audit logging, and least privilege.
