# JobHunter

JobHunter is a production-grade, multi-user AI-powered job search and application SaaS platform (Phase 4: authorised job discovery).

This repository currently contains:

- Architecture and planning docs in [`docs/`](./docs/README.md)
- A Next.js App Router foundation (TypeScript, Tailwind CSS, shadcn/ui-style components)
- Firebase Authentication (email/password, logout, password reset, email verification)
- Protected routes via Next.js Proxy + server-side session verification
- Candidate profile editor with validated TypeScript/Zod schemas and PostgreSQL persistence
- Job preferences, languages, and work authorisation settings
- Profile completion indicator and onboarding wizard
- Private CV upload (PDF/DOCX/TXT) to user-scoped Firebase Storage
- Genkit/Gemini structured CV extraction with evidence checks and no fabrication
- Career knowledge base with per-fact review, approval, and profile application
- CV preview and printable document view
- Authorised Greenhouse, Lever, and user-configured HTTPS JSON feed job discovery
- Normalised, deduplicated, filterable, and paginated job storage with expiry checks
- Environment variable validation
- Vitest + Playwright test setup
- Firebase Emulator configuration
- GitHub Actions CI (format, lint, typecheck, unit tests, build, Playwright smoke tests)

## Tech stack

- Next.js (App Router) + React + TypeScript
- Tailwind CSS v4 + shadcn/ui-style UI primitives
- Lucide icons
- Firebase (Auth/Storage client + Admin server scaffolding)
- PostgreSQL via Firebase SQL Connect / `pg` repository layer
- Vitest (unit tests)
- Playwright (E2E smoke tests)

## Prerequisites

- Node.js 20+
- npm 10+
- (Optional) Firebase CLI for emulator workflows: `npm install -g firebase-tools`

## Local setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a local env file:

   ```bash
   cp .env.example .env.local
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env.local
   ```

3. Fill in values in `.env.local` as needed.

   Notes:
   - `NEXT_PUBLIC_*` variables are browser-safe public config.
   - Server-only variables (`FIREBASE_PRIVATE_KEY`, `DATABASE_URL`, `GEMINI_API_KEY`, etc.) must never be exposed to client code.
   - Enable Email/Password sign-in in Firebase Authentication.
   - Set Firebase Authorized Domains for `localhost` and your deployment host.
   - Set `DATABASE_URL` to a PostgreSQL database for profile and document persistence.
   - Set `GEMINI_API_KEY` server-side to enable CV extraction; the key is never sent to the browser.
   - Set `FIREBASE_STORAGE_BUCKET` so original CVs can be stored in Cloud Storage.

## Run the app

```bash
npm run dev
```

Open http://localhost:3000. The root route redirects to `/dashboard`.

## Scripts

```bash
npm run dev            # Start Next.js dev server
npm run build          # Production build
npm run start          # Start production server
npm run lint           # ESLint
npm run typecheck      # TypeScript type check
npm run format         # Format with Prettier
npm run format:check   # Check formatting
npm run test           # Vitest unit tests
npm run test:watch     # Vitest watch mode
npm run test:e2e       # Playwright smoke tests
```

## Firebase Emulator support (scaffold)

This repo includes `firebase.json`, `.firebaserc`, and placeholder rules for local emulator use.

1. Set emulator env vars in `.env.local`:

   ```env
   NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true
   NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL=http://127.0.0.1:9099
   NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
   NEXT_PUBLIC_STORAGE_EMULATOR_HOST=127.0.0.1:9199
   ```

2. Start emulators (requires Firebase CLI):

   ```bash
   firebase emulators:start
   ```

3. Start the app in another terminal:

   ```bash
   npm run dev
   ```

## PostgreSQL migrations

Set `DATABASE_URL` in `.env.local`, then run:

```bash
DATABASE_URL="postgresql://..." npm run db:migrate
```

For local Docker/self-managed PostgreSQL without TLS validation:

```bash
DATABASE_URL="postgresql://..." DB_SSL=false npm run db:migrate
```

The Phase 2 migration creates tables for users, profiles, preferences, employment records, education records, skills, languages, and audit events. The Phase 3 migration adds `documents`, `document_extractions`, `career_facts`, `ai_generation_runs`, and `certifications`. The Phase 4 migration adds `job_sources`, `jobs`, and `job_discovery_runs`. Migrations are idempotent and applied in filename order.

## SQL Connect / PostgreSQL configuration

Typed config lives in `src/lib/db/config.ts`; env validation lives in `src/env.ts`.
Repository operations are scoped by a server-derived `user_id` and include ownership checks.

Expected server-side variables:

- `DATABASE_URL` (preferred)
- `SQL_CONNECT_INSTANCE`
- `SQL_CONNECT_DATABASE`

## Phase 2–4 scope (what is implemented)

- Email/password registration, login, logout, password reset, and email verification
- Secure HttpOnly session cookie created from a verified Firebase ID token
- Next.js Proxy route protection plus server-side session/email verification checks
- Onboarding wizard and candidate profile editor
- Multiple employment, education, skill, and language records
- Job preferences, language/proficiency, and work authorisation settings
- Profile completion indicator
- Validated TypeScript/Zod schemas for all profile fields
- Server-side ownership checks on every profile/preferences operation
- Edit and delete profile data with loading, validation, and error states
- Automated auth/access-control tests and Playwright route-protection tests
- CV upload APIs with type, size, magic-byte, and per-user path validation
- Grounded AI extraction: values without matching source evidence are discarded
- Individual career facts with description, category, source document, confidence, and verification/confirmation status
- Fact edit, approve, reject, delete, and apply-to-profile workflows
- Profile completeness indicator shared by profile and document pages
- CV preview page with approved facts, missing information, and print/download actions
- Unit tests using a sample CV fixture (`tests/fixtures/sample-cv.txt`)
- Per-user authorised job sources with validated Greenhouse/Lever/feed configuration
- `JobSourceProvider` adapters with read-only documented endpoints, retries, rate limits, and bounded pagination
- Normalised job fields, source attribution, dedupe keys, discovery runs, and expiry detection
- Mocked integration tests for all three Phase 4 providers

## Deployment targets

- GitHub: `https://github.com/leoblixt25/jobhunter`
- Firebase App Hosting URL: `https://jobhunter-583de.web.app/`
- Firebase project ID: `jobhunter-583de`
- Live branch: `main`

`apphosting.yaml` contains safe public defaults. Configure the remaining Firebase
client values and server secrets in the Firebase console before the first rollout:

- Public standard variables: `NEXT_PUBLIC_FIREBASE_API_KEY`,
  `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`,
  `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- Secrets: `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`,
  `FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`

Run all migrations (Phase 2–4) against the production PostgreSQL database before
going live. To create the backend from the CLI:

```bash
firebase apphosting:backends:create --project jobhunter-583de
```

No deployment is performed by this repository setup alone.

## Not implemented yet (by design)

- Application submissions
- Matching and document-generation engines
- Background workers/schedulers
- Automated application submission
