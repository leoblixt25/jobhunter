# Product Requirements Document (PRD)

## 1. Overview

**Product name (working):** JobHunter  
**Document status:** Draft v1  
**Date:** 2026-12-17

JobHunter is a production-grade, multi-user SaaS platform that helps job seekers manage their professional profile, discover relevant jobs, evaluate fit, tailor application materials, and submit applications through authorized integrations. The platform uses AI to assist with matching and drafting, while keeping the user in control of factual accuracy and final submission decisions.

## 2. Problem Statement

Job seekers often manage job search across multiple boards, spreadsheets, and document versions. Repeated tasks (finding relevant roles, adapting CVs, writing cover letters, answering similar application questions) are time-consuming and error-prone. Existing tools often optimize only one step (search or resume writing) and do not provide an auditable, user-controlled end-to-end workflow.

## 3. Goals

- Provide a single workspace for profile, CVs, job discovery, matching, and applications.
- Reduce time spent on repetitive application preparation tasks.
- Improve relevance of job matches using profile- and CV-grounded analysis.
- Generate tailored, truthful application materials with explicit user review.
- Support recurring job searches on hourly, daily, weekly, and monthly schedules.
- Support authorized application submission integrations with auditability.
- Operate as a secure multi-tenant SaaS with strict user data separation.

## 4. Non-Goals (Initial Release)

- Scraping or automating interactions with websites that do not provide authorized integration paths.
- Fully autonomous job submission without user-configured approval rules.
- Fabricating candidate experience, skills, certifications, or answers.
- Acting as an employer/ATS system.
- Guaranteeing job placement or interview outcomes.
- Supporting every global job board in v1; integrations are added via connectors.

## 5. Target Users & Personas

### 5.1 Primary Persona: Active Job Seeker
- **Needs:** Find relevant roles quickly, tailor applications, track status.
- **Pain points:** Repetitive forms, inconsistent CV versions, missed opportunities.
- **Success:** Applies to more relevant roles with less manual effort.

### 5.2 Secondary Persona: Passive Candidate
- **Needs:** Periodic alerts for high-match roles.
- **Pain points:** No time for daily manual searching.
- **Success:** Receives scheduled digests and prepares applications when ready.

### 5.3 Secondary Persona: Career Coach / Advisor (Future)
- **Needs:** Review candidate materials and application strategy.
- **Note:** Not in v1 scope; data model should not block future collaboration features.

## 6. Core User Journeys

1. **Onboarding:** User signs up, creates profile, uploads CV, sets preferences.
2. **Profile enrichment:** System extracts structured data from CV; user reviews and corrects.
3. **Job discovery:** User runs a search or configures a recurring search.
4. **Match review:** System scores/ranks jobs against profile and explains fit/gaps.
5. **Application preparation:** System drafts tailored CV, cover letter, and question answers grounded in user data; user edits and approves.
6. **Submission:** User submits via an authorized integration or uses an assisted submission package.
7. **Tracking:** User tracks application status, outcomes, and follow-up tasks.

## 7. Functional Requirements

### 7.1 Authentication & Account
- FR-AUTH-01: Users can sign up/sign in using Firebase Authentication.
- FR-AUTH-02: Support email/password and OAuth providers configured in Firebase (provider list is deployment-configurable).
- FR-AUTH-03: Each user has an isolated tenant scope; no cross-user data access.
- FR-AUTH-04: Users can manage sessions and delete their account.

### 7.2 Profile & Preferences
- FR-PROF-01: Users can create/edit a professional profile (personal details, summary, work experience, education, skills, certifications, languages, links).
- FR-PROF-02: Users can define job preferences (titles, locations, remote/on-site/hybrid, salary range, employment type, industries, excluded companies/keywords).
- FR-PROF-03: Users can set application defaults (tone, preferred CV version, approval mode).
- FR-PROF-04: Profile changes are version-audited (timestamped updates).

### 7.3 CV & Document Management
- FR-DOC-01: Users can upload CVs (PDF, DOCX) to Firebase Cloud Storage.
- FR-DOC-02: System extracts structured profile/CV data; extracted data is marked as "needs review" until confirmed by user.
- FR-DOC-03: Users can store multiple CV versions and select a base CV.
- FR-DOC-04: System can generate tailored CV drafts and cover letters.
- FR-DOC-05: Generated documents are stored with metadata (source job, base CV, prompt/template version, timestamp).
- FR-DOC-06: Users can download/export generated documents.

### 7.4 Job Search & Discovery
- FR-JOB-01: Users can run on-demand job searches using configured connectors and filters.
- FR-JOB-02: Users can save search definitions.
- FR-JOB-03: Users can schedule recurring searches: hourly, daily, weekly, monthly.
- FR-JOB-04: System deduplicates jobs across sources and runs.
- FR-JOB-05: Users can view job details, source, and freshness.
- FR-JOB-06: Users can save, hide, or mark jobs as not relevant.

### 7.5 Matching & Recommendations
- FR-MATCH-01: System computes a match score and explanation for a job against a selected profile/CV.
- FR-MATCH-02: Explanations include strengths, gaps, and evidence from the user's profile/CV.
- FR-MATCH-03: System must not claim skills/experience not present in user-provided data.
- FR-MATCH-04: Users can provide feedback (relevant/not relevant) to improve ranking preferences.

### 7.6 Application Preparation
- FR-APP-01: Users can create an application workspace for a job.
- FR-APP-02: System can draft a tailored CV, cover letter, and answers to application questions.
- FR-APP-03: Draft answers must be grounded in user data; unknown/missing facts produce "needs user input" prompts.
- FR-APP-04: User can edit all generated content before approval.
- FR-APP-05: User must explicitly approve an application package before submission (default).

### 7.7 Application Submission
- FR-SUB-01: System supports submission through authorized integrations only.
- FR-SUB-02: System supports an assisted submission package (pre-filled materials, checklist, destination link) when direct integration is unavailable.
- FR-SUB-03: Submissions are idempotent and auditable (who/when/what/which artifact versions).
- FR-SUB-04: System records submission status and external reference IDs when provided by integration.
- FR-SUB-05: Failures are surfaced with actionable error states and retry options.

### 7.8 Scheduling & Notifications
- FR-SCHED-01: Users can configure recurring search schedules (hourly/daily/weekly/monthly) and timezone.
- FR-SCHED-02: System runs scheduled searches reliably and records run history.
- FR-SCHED-03: Users receive in-app notifications (and optional email, deployment-configurable) for new matches and job run results.
- FR-SCHED-04: Users can pause/resume/delete schedules.

### 7.9 Tracking & Audit
- FR-TRACK-01: Users can track application stages (draft, approved, submitted, interview, offer, rejected, withdrawn).
- FR-TRACK-02: System keeps an audit trail for AI generations, approvals, and submissions.
- FR-TRACK-03: Users can add notes and follow-up reminders.

### 7.10 Administration (Internal)
- FR-ADMIN-01: Internal admins can manage connector configurations and feature flags.
- FR-ADMIN-02: Internal admins can view system health and job execution metrics (no access to user document contents by default).

## 8. Non-Functional Requirements

### 8.1 Security & Privacy
- NFR-SEC-01: Strict tenant isolation on every read/write.
- NFR-SEC-02: All data encrypted in transit (TLS) and at rest (cloud provider defaults).
- NFR-SEC-03: Secrets/API keys stored in server-side secret management; never in frontend.
- NFR-SEC-04: Least-privilege IAM for services.
- NFR-SEC-05: PII access logged and auditable.

### 8.2 Reliability
- NFR-REL-01: Background jobs are retryable and idempotent.
- NFR-REL-02: Scheduled runs have at-least-once execution semantics with dedupe.
- NFR-REL-03: External integration failures do not corrupt local application state.

### 8.3 Performance
- NFR-PERF-01: Typical UI page loads < 2.5s on broadband for authenticated pages (excluding large file uploads).
- NFR-PERF-02: On-demand search/match requests return progress feedback; long-running work is async.
- NFR-PERF-03: System supports pagination/filters for large job lists.

### 8.4 Scalability
- NFR-SCALE-01: Stateless app tier; horizontal scaling via Firebase App Hosting/Functions.
- NFR-SCALE-02: Queue-based background processing for spikes.

### 8.5 Maintainability & Extensibility
- NFR-MAINT-01: Modular service boundaries and typed interfaces.
- NFR-MAINT-02: Connector and AI provider abstractions allow adding integrations/providers without core rewrites.
- NFR-MAINT-03: Schema migrations are versioned and repeatable.

### 8.6 Observability
- NFR-OBS-01: Structured logs, metrics, and traces for API and background jobs.
- NFR-OBS-02: Job run and AI generation metadata captured for debugging and cost monitoring.

### 8.7 Compliance & Data Governance
- NFR-COMP-01: User data export and deletion supported.
- NFR-COMP-02: Data retention policies configurable per environment.
- NFR-COMP-03: AI outputs retain provenance metadata (model/provider, prompt version, input references).

## 9. Constraints & Assumptions

- Stack is fixed to the technologies specified by the product owner.
- External job/submission integrations must be documented and authorized; availability depends on provider terms and credentials.
- Gemini is the initial AI provider; architecture must allow swapping providers.
- PostgreSQL is the system of record for application data.
- File contents (CVs, generated documents) are stored in Cloud Storage; DB stores metadata and references.
- The platform assists with applications; it does not misrepresent users.

## 10. Success Metrics

- Time from "job found" to "application package ready".
- % of generated drafts accepted with minor edits.
- Match relevance feedback rate (relevant vs not relevant).
- Scheduled search success rate and duplicate rate.
- Submission success rate (for enabled integrations).
- User retention and weekly active users.
- Cost per active user (AI + infrastructure).

## 11. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| External API terms/availability change | Integration breakage | Connector abstraction, health checks, feature flags, graceful fallback to assisted mode |
| AI hallucinated claims | Trust/legal risk | Grounding rules, evidence-required outputs, "needs user input" behavior, mandatory review |
| Duplicate or stale job data | Poor UX | Canonical dedupe keys, source timestamps, expiration rules |
| Background job failures/retries | Missing or duplicate actions | Idempotency keys, state machines, transactional outbox |
| Sensitive data exposure | Security/compliance incident | Strict tenancy, least privilege, encryption, audit logs, secret management |
| Cost spikes from AI/search | Margin risk | Quotas, caching, batching, model tier selection, usage monitoring |

## 12. Release Scope (MVP)

**MVP includes:**
- Auth, profile, CV upload/extraction review.
- Manual job search + saved searches.
- Recurring searches (daily/weekly minimum; architecture supports hourly/monthly).
- Match scoring/explanations.
- Tailored CV/cover letter/question-answer drafting.
- Assisted submission package + one authorized direct submission connector (when credentials available).
- Application tracking and audit trail.

**Post-MVP:**
- Additional connectors.
- Multi-CV A/B insights.
- Collaboration/recruiter coach features.
- Advanced learning from user feedback.
- Browser-assisted flows only where explicitly authorized and compliant.
