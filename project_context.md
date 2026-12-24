# JobHunter — Project Context

Complete working context for the JobHunter repository. Last updated: 2026-12-24.

## 1. Product summary

JobHunter is a multi-user, AI-assisted job search and application platform. Phases 1–10 are implemented end to end: profile/onboarding, CV upload and grounded extraction, career fact catalog, job discovery and normalization, matching, grounded document drafting with human approval, application Q&A with human approval, assisted application submission packages, recurring automation/schedules, privacy export/deletion/retention, and audit logging.

Core product guardrails (do not relax):

- Never fabricate qualifications, CV facts, or application answers. All AI output is grounded in user-approved source facts and requires explicit human approval before use.
- No browser automation, CAPTCHA bypass, or unauthorized automatic posting. `SUBMISSION_PROVIDER=assisted` by default; `mock` is local/test only; `authorized_api` is unavailable without an authorized connector.
- User identity is always server-derived from the verified Firebase session cookie; every data access is scoped by `user_id` ownership checks in server repositories.
- No secrets in client bundles or git; never commit `.env.local`, `.dev.vars`, or service-account JSON.
- No external endpoint or hosted service invented for submissions.

## 2. Stack and hosting

| Layer        | Choice                                                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework    | Next.js 16.5.3 (App Router, Turbopack), React 19.3.1, TypeScript 5, Tailwind CSS v4, shadcn/ui-style components (`src/components/ui`)                                                                                     |
| Runtime      | Cloudflare Workers (Free) via `@opennextjs/cloudflare` 1.21.2 (`wrangler.jsonc`, `open-next.config.ts`, `compatibility_date: 2026-12-01`, `nodejs_compat`)                                                                |
| Auth         | Firebase Authentication (Google sign-in) on `jobhunter-583de`; server verifies Firebase ID tokens from an HttpOnly session cookie (`src/lib/auth/session.ts`, `src/lib/firebase/auth.ts`)                                 |
| Database     | Cloud Firestore `(default)` in `jobhunter-583de` — system of record. Transport: `src/lib/db/firestore-rest.ts` (Firestore REST v1 + WebCrypto RS256 service-account JWT for OAuth2), wrapped by `src/lib/db/firestore.ts` |
| File storage | Firebase Storage (`jobhunter-583de.firebasestorage.app`); server-side Admin SDK (`src/lib/documents/storage.ts`) with tenant-scoped paths and signed download URLs                                                        |
| AI           | Gemini REST `generateContent` with JSON `responseSchema` (`src/lib/ai/gemini-provider.ts`) behind the provider-neutral `AIProvider` interface (`src/lib/ai/provider.ts`, `src/lib/ai/index.ts`); server-only              |
| Tests        | Vitest 4.1.12 (98 unit/integration tests, 19 files), Playwright (7 local E2E smoke tests), GitHub Actions CI (Node 24)                                                                                                    |

### Why Firestore REST instead of `firebase-admin/firestore`

`firebase-admin/firestore` uses protobufjs `new Function` code generation, which fails in Cloudflare `workerd` with `EvalError: Code generation from strings disallowed for this context`. Firebase Admin Auth and Storage work on Workers; Firestore is accessed via REST v1 using an RS256 JWT signed with WebCrypto PKCS#8 (`aud: "https://oauth2.googleapis.com/token"`, scope `https://www.googleapis.com/auth/datastore`). `getFirestoreDb()` in `src/lib/db/firestore.ts` provides an SDK-compatible facade (including `collectionGroup` via `:runQuery`) so repository code remains portable.

Similarly, `genkit` pulls in `express` as an external module that fails on `workerd`, so `GeminiProvider` calls the Gemini REST API directly while preserving the `AIProvider` contract.

### Hosting decisions

- Firebase `jobhunter-583de` stays on **Spark**. Firebase App Hosting, Cloud Functions, Cloud Run, and Cloud Scheduler require Blaze and are **not used**.
- `apphosting.yaml` and the App Hosting sections in `docs/12-deployment-runbook.md` are historical defaults only, unused on this path.
- Build: `npx @opennextjs/cloudflare build` (`npm run cf:build`). Deploy: `npx @opennextjs/cloudflare deploy` (`npm run cf:deploy`). Do **not** use standalone `next build` or `wrangler deploy` as deploy commands.
- Repository: `https://github.com/leoblixt25/jobhunter` (`main`).
- Worker URL: `jobhunter.leo-blixt77.workers.dev`.

## 3. Repository layout

```text
src/app/                  Next.js App Router pages and API route handlers
  (auth)/                 /login, /register, /reset-password, /verify-email
  (dashboard)/            /dashboard, /profile, /onboarding, /documents, /jobs,
                          /matches, /applications, /schedules, /settings, /audit,
                          /integrations, /notifications
  api/                    50+ REST handlers (see section 7)
src/components/           UI components by domain (auth, profile, jobs, matches,
                          documents, applications, automation, settings, ui, layout)
src/lib/db/               Firestore REST transport + helper API + 9 repositories
  firestore-rest.ts       REST v1: get/list/runQuery/commit/beginTransaction/rollback
  firestore.ts            Row helpers, deterministic IDs, transactions, audit,
                          user-collection deletion, getFirestoreDb() facade
  repositories/           profile, documents, generated-documents, jobs, matches,
                          application-answers, submissions, automation, privacy
  migrations/001..009     Historical SQL migration files (logical schema reference;
                          not executed on Firestore)
  client.ts, config.ts    Legacy PostgreSQL helpers (unused by app runtime)
src/lib/ai/               AIProvider, GeminiProvider, grounded extraction/drafting/QA
src/lib/auth/             Session cookie + Firebase Auth verification
src/lib/firebase/         Client/server Firebase initialization
src/lib/documents/        Upload validation, text extraction, Storage, CV service
src/lib/jobs/             Greenhouse, Lever, manual feed connectors, normalization
src/lib/matching/         Deterministic scoring and views
src/lib/applications/qa/  Grounded application Q&A
src/lib/submissions/      Assisted package builder, state machine, providers
src/lib/automation/       Schedules, pipeline, task workers, state machine
src/lib/privacy/          Export, deletion requests/processor, retention
src/env.ts                Zod-validated server and NEXT_PUBLIC_* env schemas
src/proxy.ts              Next.js middleware (route protection / redirects)
tests/                    unit/, integration/, e2e/
docs/01..13               PRD, architecture, schema, API, AI, connectors,
                          submissions, security, phases, tests, readiness,
                          deployment runbook, final test report
firestore.rules           Deny-all for direct clients (intentionally not weakened)
storage.rules             User-scoped storage rules
firebase.json             Rules config only (hosting/app hosting not used for deploy)
wrangler.jsonc            Cloudflare Workers config
open-next.config.ts       @opennextjs/cloudflare config
.env.example              Environment variable template
```

## 4. Data model (Cloud Firestore)

All application data lives in Firestore; no SQL migrations are run. Field names remain snake_case and the logical layout mirrors `src/lib/db/migrations/001`–`009` (9 historical schema phases). There is no schema rewrite and no data deletion of existing records.

- **Per-user tenant subcollections:** `users/{uid}/{collection}/{docId}` where `uid` is the internal user ID. `USER_COLLECTIONS` (32 collections) in `src/lib/db/firestore.ts`:
  `profile`, `preferences`, `employments`, `educations`, `skills`, `languages`, `certifications`, `documents`, `aiGenerationRuns`, `documentExtractions`, `careerFacts`, `jobSources`, `jobs`, `jobDiscoveryRuns`, `jobMatches`, `jobUserStates`, `generatedDocuments`, `generatedDocumentExports`, `applicationAnswers`, `answerLibrary`, `applications`, `applicationArtifacts`, `applicationApprovals`, `submissions`, `submissionAttempts`, `savedSearches`, `searchSchedules`, `automationRuns`, `automationTasks`, `automationEvents`, `userDeletionRequests`, `dataExportRequests`.
- **Global collections:** `users` (Firebase UID → internal user lookup), `auditEvents`, `automationLocks` (deterministic lock/idempotency pointers).
- **Integrity techniques:** `deterministicId(namespace, key)` enforces SQL-style unique constraints; `withTransaction` enforces all reads before writes (Firestore requirement); `patchRow` uses update masks; `appendAuditEvent` writes tenant-scoped audit events (`entity_id` may live in `payload`, with fallback to `payload.entity_id`); `deleteUserCollections` and `deleteUserAuditEvents` implement account deletion.
- **Security:** `firestore.rules` is intentionally deny-all for direct browser clients. All access flows through server-side Admin credentials with server-derived `user_id` checks. Browser Firebase SDKs use only Auth and Storage.

Repository-to-domain mapping:

| Repository               | Owns                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `profile.ts`             | Users, profile, preferences, employments, educations, skills, languages, certifications |
| `documents.ts`           | Original documents, extraction runs, career facts                                       |
| `generated-documents.ts` | Generated drafts, approvals, exports                                                    |
| `jobs.ts`                | Job sources, discovery runs, saved searches, jobs                                       |
| `matches.ts`             | Job matches and user job states                                                         |
| `application-answers.ts` | Answer library, application Q&A answers, approvals                                      |
| `submissions.ts`         | Applications, artifacts, submissions, attempts, idempotency locks                       |
| `automation.ts`          | Schedules, runs, tasks, events, distributed locks, collection-group scans               |
| `privacy.ts`             | Audit events, data export requests, deletion requests, retention, full user deletion    |

## 5. Key workflows

1. **Auth & onboarding:** Google sign-in via Firebase Auth → server-verified session cookie → `getOrCreateUser` → profile/preferences records → onboarding wizard → completion score (`src/lib/profile-completion.ts`).
2. **CV & facts:** Upload (type/size/magic-byte validation) → Firebase Storage under tenant-scoped path → text extraction (`pdf-parse`, `mammoth`) → grounded Gemini extraction with explicit Zod schema → user reviews/approves extracted values into `careerFacts`.
3. **Job discovery & matching:** Authorized public job feeds (Greenhouse, Lever, manual feed) → normalized `jobs` → deterministic scoring against approved profile/facts (`src/lib/matching/score.ts`) → recommended / saved / hidden / applied views.
4. **Document generation:** User-selected approved facts only → grounded Gemini draft → edit/approve → DOCX/PDF export (`docx`, `pdfkit`).
5. **Application Q&A:** Grounded answers from approved facts + job description; approval required before inclusion in a submission package.
6. **Assisted submissions:** Server builds an application package (CV + approved draft + approved answers); no external POST; user downloads/submits manually and records completion. State machine + rate limits + deterministic idempotency locks prevent duplicates.
7. **Automation:** Schedules (`searchSchedules`), collection-group due scan, runs/tasks/events, lease-based task claiming with `automationLocks`. `AUTOMATION_ENABLED=false` by default; no Blaze scheduler exists on the chosen path.
8. **Privacy:** Structured audit log, full account export, queued deletion requests + internal-only processor (`INTERNAL_TASK_TOKEN`), retention policy.

## 6. Environment variables

See `.env.example` and `src/env.ts` for the full validated schema.

**Public (`NEXT_PUBLIC_*`, browser-safe, must match `jobhunter-583de`):**
`NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_USE_FIREBASE_EMULATORS` (default `false`), optional emulator hosts. `APP_URL` is server-side app URL.

**Server-only secrets (Cloudflare Worker secrets):**

- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (service-account JSON key; needed for Auth, Storage, and Firestore REST OAuth)
- `FIREBASE_STORAGE_BUCKET` (e.g. `jobhunter-583de.firebasestorage.app`)
- `GEMINI_API_KEY`
- `INTERNAL_TASK_TOKEN` (only if internal privacy/automation endpoints are used)

**Server-only config (defaults in `src/env.ts`):**
`AI_PROVIDER=gemini`, `AI_MODEL_EXTRACTION`, `AI_MODEL_GENERATION`, `AI_MODEL_QA`, `AI_TIMEOUT_MS`, `SUBMISSION_PROVIDER=assisted`, `AUTOMATION_ENABLED=false`, `DATA_RETENTION_DAYS=365`, `AI_RAW_DATA_RETENTION_DAYS=30`, job source timeouts/retries, submission rate limits. `DATABASE_URL` and `SQL_CONNECT_*` are unused legacy variables retained only for historical migration scripts.

Local development uses `.env.local` (Next.js) and `.dev.vars` (Wrangler/OpenNext preview); both are gitignored.

## 7. API surface

All handlers set `runtime = "nodejs"` and `dynamic = "force-dynamic"` where needed and use `apiSuccess`/`apiError` (`src/lib/api-response.ts`). Unauthenticated requests return `401 UNAUTHORIZED`.

- Auth/session: `GET /api/me`, `POST /api/auth/session`, `POST /api/auth/logout`
- Profile: `/api/profile`, `/api/profile/preferences`
- Documents & AI: `/api/documents`, `/api/documents/[documentId]` (+ `/apply`, `/download-url`, `/extract`), `/api/facts/[factId]`, `/api/document-generations` (+ `/[generationId]`, `/approve`, `/export`)
- Jobs & sources: `/api/jobs`, `/api/jobs/[jobId]` (+ `/refresh`), `/api/jobs/search`, `/api/jobs/sources`, `/api/jobs/sources/[sourceId]`
- Matches: `/api/matches`, `/api/matches/[jobId]`, `/api/matches/[jobId]/state`
- Applications & submissions: `/api/applications/[jobId]/answers`, `/package`, `/package/approve`, `/submissions`, `/api/applications/answers/[answerId]` (+ `/approve`), `/api/submissions/[submissionId]` (+ `/cancel`, `/complete-assisted`, `/retry`), `/api/settings/submission`
- Automation: `/api/automation`, `/api/automation/dispatch`, `/api/automation/schedules` (+ `/[scheduleId]`, `/pause`, `/resume`, `/run`)
- Privacy: `/api/privacy/audit`, `/export`, `/deletion`, `/deletion/[requestId]`, `/process-deletions`, `/retention`

## 8. Scripts and CI

```bash
npm run dev            # next dev
npm run build          # next build (verification only)
npm run lint           # eslint . (ignores .next, .open-next, .wrangler)
npm run typecheck      # tsc --noEmit
npm run format:check   # prettier --check .
npm test               # vitest run
npm run test:e2e       # playwright test (local dev server)
npm run cf:build       # npx @opennextjs/cloudflare build
npm run cf:preview     # cf:build + npx @opennextjs/cloudflare preview
npm run cf:deploy      # cf:build + npx @opennextjs/cloudflare deploy
npm run cf:typegen     # wrangler types
```

`.github/workflows/ci.yml` runs `npm ci`, format:check, lint, typecheck, test, build, and Playwright E2E on pushes/PRs to `main` (Node 24, Linux). On Windows, `npm run cf:build` can hit an `EPERM symlink` issue in `@opennextjs/aws`'s `copyTracedFiles.js`; use WSL/Linux or CI for the Cloudflare build. `.wrangler/` is gitignored.

## 9. Verification status (current working tree)

Local checks on the Firestore + Gemini REST migration:

- `npm run format:check`, `npm run lint`, `npm run typecheck`: PASS
- `npm test`: **98 tests / 19 files PASS**
- `npm run build` and `npm run cf:build`: PASS (`.open-next/worker.js` produced)
- `npm run test:e2e`: **7 Playwright tests PASS** (local dev)
- `npx @opennextjs/cloudflare preview --port 8787` with `.dev.vars`: all public/auth pages 200, all protected pages 307 → `/login?next=...`, all unauthenticated API routes 401, zero workerd runtime errors
- Live `workerd` Firestore REST probe: OAuth JWT, get, list, save, transaction (reads-before-writes), audit append, audit/user-collection deletion all returned HTTP 200/expected data against `jobhunter-583de`

Live Firebase inspection (`jobhunter-583de`): Auth has 2 Google users; Firestore `(default)` reachable with 0 collections; Storage bucket `jobhunter-583de.firebasestorage.app` does **not** exist yet.

## 10. Current blockers / not yet done

Production readiness is **NO-GO** until these are closed (see `docs/11-production-readiness.md`, `docs/12-deployment-runbook.md` §3.1, `docs/13-final-test-report.md`):

1. **Cloudflare auth / deploy:** `npx wrangler whoami` is unauthenticated (token refresh returned `invalid_grant`). User opted to log in/configure themselves. After pushing `16126f3`, the live Worker serves `/dashboard` → 307 `/login`, `/login` → 200, `/api/me` → 401, but `/api/jobs`, `/api/matches`, `/api/documents`, and `/api/automation` still return 500 (the old `genkit`/`express` build). A fresh Cloudflare build/deploy of `main` (`16126f3` or newer) is required so those routes return 401 when unauthenticated.
2. **Cloudflare Worker vars/secrets not set:** public `NEXT_PUBLIC_*` + `APP_URL`, and secrets `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_STORAGE_BUCKET`, `GEMINI_API_KEY` (and `INTERNAL_TASK_TOKEN` if internal endpoints are used).
3. **Firebase Storage bucket not provisioned:** create `jobhunter-583de.firebasestorage.app` and deploy `storage.rules`.
4. **Firebase Auth Authorized domains:** add `jobhunter.leo-blixt77.workers.dev` (or custom domain).
5. **No valid `GEMINI_API_KEY`:** AI extraction/generation live smoke not run.
6. **Live production checks missing:** Firestore tenant isolation, export/deletion drill, backup/restore drill, monitoring/alerting, budget alerts, post-deploy smoke and `wrangler tail` review.

## 11. Reference documents

- `docs/01-product-requirements-document.md` — product requirements
- `docs/02-technical-architecture.md` — architecture and module boundaries
- `docs/03-database-schema.md` — 9-phase logical schema (mirrored in Firestore)
- `docs/04-api-specification.md` — API contract
- `docs/05-ai-workflow-architecture.md` — grounded AI workflows
- `docs/06-job-source-connector-architecture.md` — job connectors
- `docs/07-application-submission-architecture.md` — assisted submission design
- `docs/08-security-and-privacy-architecture.md` — security, tenancy, privacy
- `docs/09-development-phases.md` — phase history
- `docs/10-testing-and-deployment-strategy.md` — test/deployment strategy
- `docs/11-production-readiness.md` — NO-GO gates
- `docs/12-deployment-runbook.md` — Cloudflare + Firebase Spark setup, smoke, rollback, backups
- `docs/13-final-test-report.md` — verification snapshot and open blockers
