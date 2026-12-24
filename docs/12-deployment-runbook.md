# Deployment & Rollback Runbook

## 1. Purpose

This Phase 10 runbook defines the intended GitHub → Firebase App Hosting release flow, environment separation, secret handling, monitoring, backup/recovery, and rollback for JobHunter. It complements [10-testing-and-deployment-strategy.md](./10-testing-and-deployment-strategy.md) and [11-production-readiness.md](./11-production-readiness.md).

**Status: NO DEPLOYMENT HAS BEEN PERFORMED.** The current repository contains CI checks and App Hosting defaults, not a completed production rollout.

**Chosen hosting path (Spark-safe):** keep Firebase `jobhunter-583de` on the free **Spark** plan for Google Auth and Firebase Storage, and host the Next.js server on **Cloudflare Workers (Free)** using `@opennextjs/cloudflare`. Firebase App Hosting, Cloud Functions, Cloud Run, and Google Cloud Scheduler all require Blaze and are therefore **not used** on this path (see Section 3.1).

## 2. Known blockers before any rollout

| Blocker | Impact | Required action |
|---|---|---|
| Firestore Admin credentials not configured in Cloudflare | App database unreachable | Set `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` as Worker secrets; Firestore must be enabled in `jobhunter-583de`. Keep `firestore.rules` deny-all for direct clients. |
| No valid `GEMINI_API_KEY` confirmed | AI extraction/generation cannot be production-smoke-tested | Add env-specific server secret; run a grounded AI smoke test. |
| Cloudflare account/env vars not configured | No live Worker runtime for Next.js API routes | Connect `leoblixt25/jobhunter` to Cloudflare Workers CI and set vars/secrets in Section 3.1. |
| Firebase Auth authorized domains not updated for Cloudflare | Google sign-in popup fails on the Workers domain | Add `<worker>.workers.dev` / custom domain in Firebase Console → Authentication → Settings → Authorized domains. |
| No real authorized submission connector configured | `authorized_api` submissions must stay disabled | Keep `SUBMISSION_PROVIDER=assisted`, or add a documented connector with credentials before enabling. Never use `mock` in production. |
| No deployment performed | No live smoke, monitoring, or rollback evidence | Execute the Cloudflare Workers rollout after gates are closed. |
| Blaze-only services unavailable on Spark | App Hosting, Cloud Scheduler/Tasks, Functions, Cloud Run cannot be used | Keep `AUTOMATION_ENABLED=false`; a Cloudflare Cron Trigger calling `/api/automation/dispatch` with `INTERNAL_TASK_TOKEN` can be added later. |

## 3. Environment model

Use separate Firebase projects and resources for every environment. The repository currently documents only `jobhunter-583de`; do not reuse it for all three stages.

| Stage | Firebase project | Branch/source | Firestore database | Storage bucket | Secrets |
|---|---|---|---|---|---|
| Dev | `<jobhunter-dev>` | feature branches / dev | dedicated dev Firestore | dev bucket | dev-only Worker secrets |
| Staging | `<jobhunter-staging>` | `staging` or protected pre-release ref | dedicated staging Firestore | staging bucket | staging-only Worker secrets |
| Production | `jobhunter-583de` | `main` | `(default)` Firestore in `jobhunter-583de` | `jobhunter-583de.firebasestorage.app` | prod-only Worker secrets |

Rules:

- Never copy production data into dev/staging; use synthetic or anonymized fixtures.
- Never share service accounts, DB credentials, AI keys, or connector credentials across environments.
- Public `NEXT_PUBLIC_*` values are not secrets, but still must match the selected Firebase project.
- `apphosting.yaml` contains App Hosting defaults for `jobhunter-583de`; it is **not used** on the Spark + Cloudflare Workers path.

### 3.1 Spark + Cloudflare Workers deployment (chosen path)

Firebase Hosting at `https://jobhunter-583de.web.app` serves static files only and cannot run this Next.js server app. On the Spark plan, deploy the server to **Cloudflare Workers (Free)** via `@opennextjs/cloudflare` (`wrangler.jsonc`, `open-next.config.ts`), while keeping Firebase Auth (Google) and Firebase Storage on `jobhunter-583de`:

- **Build command:** `npx @opennextjs/cloudflare build` (`npm run cf:build`)
- **Deploy command:** `npx @opennextjs/cloudflare deploy` (`npm run cf:deploy` runs build then deploy)
- Do **not** use `next build` or `npx wrangler deploy` as the standalone Workers deployment commands.

1. Connect `https://github.com/leoblixt25/jobhunter` (`main`) to Cloudflare Workers CI with the build command above (builds on Linux, avoiding the Windows symlink limitation of OpenNext). Alternatively run `npm run cf:deploy` from WSL/Linux after `wrangler login`.
2. Set Cloudflare **public variables** (plain text):
   `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL` and `APP_URL` (the Workers URL), `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=false`.
3. Set Cloudflare **secrets** (encrypted, server-only):
   `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_STORAGE_BUCKET`, `GEMINI_API_KEY`, and `INTERNAL_TASK_TOKEN` if internal endpoints are used. `DATABASE_URL` is no longer required.
4. In Firebase Console → Firestore Database, create the `(default)` database in `jobhunter-583de` if it does not exist. The app stores all user data under `users/{uid}/{collection}/{docId}` plus global `users`, `auditEvents`, and `automationLocks` collections (`src/lib/db/firestore.ts`). The logical schema mirrors the historical `src/lib/db/migrations/001`–`009` SQL files; no SQL migrations are run. Keep `firestore.rules` deny-all for direct clients — the Worker uses Admin service-account credentials via the `workerd`-compatible Firestore REST v1 transport in `src/lib/db/firestore-rest.ts`, with server-derived `user_id` ownership checks on every operation.
5. In Firebase Console → Authentication → Settings → **Authorized domains**, add `<worker>.workers.dev` (or your custom domain) so Google sign-in works on the deployed URL.
6. In Firebase Console → Storage, provision the default bucket `jobhunter-583de.firebasestorage.app` if it does not exist, and deploy user-scoped production `storage.rules` before enabling uploads/downloads.
7. Deploy from `main` (`npm run cf:deploy` or Cloudflare GitHub CI) and run the Section 7.5 smoke checklist against the Workers URL.
8. `firebase deploy` on Spark only pushes `storage.rules`/`firestore.rules`; it does **not** deploy the app. Keep `AUTOMATION_ENABLED=false` until a scheduler is configured.

## 4. CI/CD state

### 4.1 Existing CI (`.github/workflows/ci.yml`)

On `push` to `main` and pull requests to `main`, CI currently runs:

1. `npm ci`
2. `npm run format:check`
3. `npm run lint`
4. `npm run typecheck`
5. `npm test`
6. `npm run build`
7. Playwright E2E (`npm run test:e2e`) with Chromium and report artifact upload

The Playwright config starts a local `npm run dev` server; current E2E results are local, not staging/production evidence.

### 4.2 Required release pipeline (after blockers close)

1. PR checks green (existing CI).
2. Protected `main` merge with reviewed migrations/config changes.
3. Apply additive migration to staging DB; deploy staging App Hosting backend.
4. Run staging smoke: sign-in, profile, CV upload/extract with valid key, job search, draft/approve, assisted submission package, export.
5. Configure/verify dashboards, alerts, budgets, and backups.
6. Manual approval gate for production.
7. Apply production migration; deploy production backend from `main`.
8. Post-deploy smoke and monitoring for at least one release window.
9. Record evidence in [13-final-test-report.md](./13-final-test-report.md).

Deployment automation is **not yet configured** in this repository. Add a deployment workflow only after project IDs, backend IDs, billing, service accounts, and secrets exist.

## 5. GitHub → Firebase App Hosting setup

1. Confirm Blaze billing is enabled on each Google Cloud project used by App Hosting.
2. Create or identify one App Hosting backend per environment (dev/staging/prod).
   - Repository already references: `firebase apphosting:backends:create --project jobhunter-583de`.
   - For new environments use the stage-specific project ID: `firebase apphosting:backends:create --project <project-id>`.
   - Confirm CLI syntax against the installed Firebase CLI before execution.
3. Connect each backend to the GitHub repository `https://github.com/leoblixt25/jobhunter` and the correct branch/ref.
   - Production should use `main` only.
   - Staging should not auto-deploy from arbitrary branches.
4. Set backend environment configuration:
   - Public standard variables: `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_APP_URL`, `APP_URL`, Firebase public client values.
   - Secrets: `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`.
   - Server-only integration settings per environment (connectors, internal task token, rate limits).
5. Grant least-privilege IAM to app runtime, workers, and scheduler identities.
6. Enable branch protection and required CI checks on `main`.
7. Verify that no secret is stored in `apphosting.yaml`, `.env.example`, git history, or the client bundle.

## 6. Secret handling and rotation

| Variable | Type | Storage | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_FIREBASE_*` | Public client config | App Hosting standard env / `apphosting.yaml` | Safe to be in browser bundle; must match project. |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Secret | Cloudflare Worker secrets | Dedicated service account per environment; grants Firestore, Auth, and Storage Admin access. |
| `GEMINI_API_KEY` | Secret | Secret Manager / App Hosting secret config | Server-only; confirm validity before AI smoke test. |
| `INTERNAL_TASK_TOKEN` | Secret | Secret Manager / Functions config | Do not expose to client; rotate if leaked. |
| Connector credentials | Secret | Secret Manager / connector config references | Only for documented, authorized integrations. |

Rotation: create new secret version → update backend/function reference → redeploy or restart consumers → revoke old credential → record date and operator. Never place rotation values in git.

## 7. Deployment procedure

### 7.1 Preflight

- [ ] CI green at the exact commit being deployed.
- [ ] All Section 2 blockers closed.
- [ ] Environment project ID, backend, branch, and URL confirmed.
- [ ] Database backup taken (Section 9).
- [ ] Migration reviewed; additive/forward-compatible where possible.
- [ ] Feature flags reviewed; `mock` provider and auto-submission disabled unless explicitly authorized.
- [ ] Budget alerts and error alerts active.

### 7.2 Database setup (Cloud Firestore)

Firestore is schemaless and requires no SQL migration run. Before rollout, confirm for each environment:

- Firestore `(default)` database exists in the selected Firebase project.
- Firebase Admin service-account secrets are set on the Worker and can read/write Firestore.
- `firestore.rules` remains deny-all for direct clients; all tenant isolation is enforced server-side in `src/lib/db/repositories/*`.
- Collection layout follows `USER_COLLECTIONS` / `GlobalCollection` in `src/lib/db/firestore.ts` (logical schema documented in `src/lib/db/migrations/001`–`009`).

### 7.3 Staging rollout

1. Trigger the staging backend rollout from the approved staging ref.
2. Wait for the new revision to become healthy.
3. Run staging smoke checks from Section 7.5.
4. Review logs and AI cost/latency for anomalies.

### 7.4 Production rollout

1. Obtain written manual approval.
2. Trigger the production Cloudflare Workers rollout from `main`.
3. Monitor rollout health; stop and roll back on Section 8 triggers.
4. Run post-deploy smoke checks.
5. Watch error rates, task backlog, connector failures, and spend for the agreed monitoring window.

### 7.5 Smoke checklist

- Sign in and load protected dashboard.
- Create/update profile; confirm server-derived `user_id` scoping.
- Upload a synthetic CV and confirm extraction (requires valid key).
- Run a job search and view normalized results.
- Generate, edit, and approve a draft.
- Create an assisted submission package; confirm no external post occurs.
- Verify audit event appears with safe metadata.
- Verify structured logs include correlation IDs and no secrets/PII.
- Verify full export/deletion workflow once implemented.

## 8. Rollback

### 8.1 Triggers

Roll back if any of the following occur after rollout: elevated 5xx/401/403 anomalies, broken auth, tenant isolation failure, data corruption, task retry storm, runaway AI spend, unauthorized submission attempt, or failed smoke check.

### 8.2 Steps

1. Pause schedulers/workers or disable the affected feature flag/connector immediately.
2. Roll the Cloudflare Worker back to the last healthy deployment (`wrangler deployments list` / `wrangler rollback`), or redeploy the last known-good commit.
3. For schema issues, prefer a forward-fix migration; avoid destructive down-migrations in production.
4. If data corruption is confirmed, stop writes, restore the last verified backup into an isolated environment, and plan a controlled recovery (Section 9).
5. Revoke/rotate any credential involved in the incident.
6. Re-run smoke checks and monitor error/queue metrics.
7. Record timeline, impact, and corrective actions.

## 9. Backup and recovery

Requirements before production:

- Schedule Firestore managed backups / exports for every production environment.
- Take a pre-deployment Firestore export before any destructive data operation.
- Back up or version user document storage; verify object paths remain tenant-scoped on restore.
- Store backup configuration and retention in the environment's settings, not in source files.
- Perform a staging restore drill and record RPO/RTO results.

Recovery procedure:

1. Declare incident and freeze writes to affected systems.
2. Identify latest clean backup/PITR target.
3. Restore DB into an isolated staging instance; restore storage objects to a separate bucket/prefix.
4. Verify row counts, tenant scoping, and audit trail integrity.
5. Replay only idempotent pending tasks after validation.
6. Switch traffic only after security and smoke checks pass.

Current status: backup/restore configuration and drill are **not verified**.

## 10. Logging, monitoring, and spending alerts

Configure before production:

- Structured JSON logs with `requestId`, `userId`, `runId`, `taskId`, `submissionId`; redact PII/secrets.
- Dashboards: API latency/5xx, auth denials, task queue depth/retries, scheduler ticks, AI latency/token usage/schema failures, connector auth failures, submission outcomes.
- Alerts: high 5xx rate, auth/permission anomaly spikes, task backlog/retry storm, scheduler failure, connector auth failure, AI provider error spike, unusual export/download activity.
- Spending alerts: GCP budget threshold alerts for the project and AI usage/cost alerts for the Gemini provider key; notify an on-call destination.
- Retain Playwright reports only as configured (currently 7 days in CI artifact upload).

Current status: **not configured/verified** in the repository.

## 11. Deployment log template

| Field | Value |
|---|---|
| Change / commit |  |
| Environment | dev / staging / prod |
| Firebase project / backend |  |
| Operator |  |
| CI evidence link |  |
| Migrations applied |  |
| Secrets/flags changed |  |
| Backup ID / timestamp |  |
| Rollout result | Success / rollback |
| Smoke result | Pass / fail |
| Alerts/spend check | OK / anomaly |
| Notes / incident links |  |

**Recorded deployment to date:** none.
