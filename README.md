# JobHunter

JobHunter is a multi-user, AI-assisted job search and application platform (Phases 1–10 implemented locally).

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4
- **Firebase Authentication (Google)**, **Cloud Firestore** (system of record; REST v1 transport with WebCrypto service-account JWT in `workerd`), and **Firebase Storage** (private user files)
- **Cloudflare Workers (Free)** via `@opennextjs/cloudflare`, keeping Firebase `jobhunter-583de` on Spark
- Gemini REST grounded AI extraction, drafting, and Q&A (server-only; `AIProvider` abstraction)
- Vitest + Playwright; GitHub Actions CI

All Firestore access is server-side in `src/lib/db/repositories/*` through `src/lib/db/firestore.ts`, with server-derived `user_id` ownership checks on every read and write. `firestore.rules` remains deny-all for direct clients; browser SDKs use only Firebase Auth and Storage. The logical collection layout mirrors the historical SQL schema in `src/lib/db/migrations/001`–`009` (no SQL migrations are run).

## Local setup

1. `npm install`
2. `cp .env.example .env.local` (or `Copy-Item .env.example .env.local` on PowerShell)
3. Fill in `.env.local`:
   - `NEXT_PUBLIC_*` are browser-safe public Firebase config values.
   - `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_STORAGE_BUCKET`, and `GEMINI_API_KEY` are **server-only secrets**; never expose them to the browser or commit them.
   - Enable Google sign-in in Firebase Authentication and add `localhost` to Authorized domains.
   - Enable the `(default)` Cloud Firestore database and provision the Storage bucket `jobhunter-583de.firebasestorage.app`.
4. `npm run dev` → http://localhost:3000

## Scripts

```bash
npm run dev            # Next.js dev server
npm run build          # Production build
npm run lint           # ESLint
npm run typecheck      # TypeScript type check
npm run format:check   # Prettier check
npm run test           # Vitest unit/integration tests
npm run test:e2e       # Playwright smoke tests
npm run cf:build       # npx @opennextjs/cloudflare build
npm run cf:deploy      # npx @opennextjs/cloudflare build && npx @opennextjs/cloudflare deploy
```

## Firebase Emulator support

1. Set `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true` and the emulator hosts in `.env.local`.
2. `firebase emulators:start`
3. `npm run dev` in another terminal.

## Deployment (Cloudflare Workers + Firebase Spark)

Build command: `npx @opennextjs/cloudflare build`
Deploy command: `npx @opennextjs/cloudflare deploy`

Do not use `next build` or `wrangler deploy` as standalone Workers deployment commands. Full variable/secrets inventory, Authorized domains, Storage setup, smoke checklist, backup, and rollback steps are in `docs/12-deployment-runbook.md` §3.1; current release gates are in `docs/11-production-readiness.md` and `docs/13-final-test-report.md`.

- Repository: `https://github.com/leoblixt25/jobhunter` (`main`)
- Firebase project: `jobhunter-583de` (Spark)
- Worker: `jobhunter.leo-blixt77.workers.dev`

Production readiness is **NO-GO** until Cloudflare Worker secrets (Firebase Admin + Gemini), the Storage bucket, Firebase Auth Authorized domains, live Firestore/tenant-isolation smoke tests, and deployment verification are completed.
