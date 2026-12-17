# AI Workflow Architecture

## 1. Purpose

This document defines how JobHunter uses Google Genkit and Gemini (initial provider) to power AI-assisted features safely. The architecture is server-side only, provider-interchangeable, auditable, and grounded in user-provided data.

## 2. AI Design Principles

1. **Server-side only:** AI keys and calls never run in the browser.
2. **Grounded in user data:** Outputs may only use facts present in profile, CV, user-provided answers, and job description.
3. **No fabrication:** Missing facts must be marked as missing and surfaced as user input requests.
4. **Human approval required:** Users review/edit drafts before any submission.
5. **Structured outputs:** Flows return typed JSON validated by schema before use.
6. **Provenance:** Every generation stores model, prompt version, input references, and timestamps.
7. **Provider abstraction:** Business logic calls an AI service interface; Gemini is an implementation detail.
8. **Cost and safety controls:** Limits, retries, timeouts, and fallback behavior are explicit.

## 3. Component Architecture

```mermaid
flowchart TB
    UI[Next.js UI] --> API[API Route Handlers]
    API --> APP[Application/Document Services]
    APP --> TASKS[Cloud Tasks]
    TASKS --> WORKER[Cloud Functions Worker]
    WORKER --> AIF[AI Service Facade]
    AIF --> GK[Genkit Flows]
    GK --> PROVIDER[AI Provider Adapter]
    PROVIDER --> GEMINI[Gemini Provider]
    PROVIDER --> FUTURE[Future Provider]
    GK --> PROMPTS[Versioned Prompt Templates]
    GK --> SCHEMAS[Output Schemas]
    WORKER --> DB[(PostgreSQL)]
    WORKER --> STORE[(Cloud Storage)]
    WORKER --> AUDIT[Audit Events]
```

## 4. Provider Abstraction

### 4.1 Interface

```ts
export interface AIProvider {
  readonly providerId: string;
  generateStructured<T>(input: StructuredGenerationInput<T>): Promise<StructuredGenerationResult<T>>;
  generateText(input: TextGenerationInput): Promise<TextGenerationResult>;
  embed?(input: EmbeddingInput): Promise<EmbeddingResult>; // optional, future
}
```

Supporting types (conceptual):
- `StructuredGenerationInput`: model, prompt/template ID, version, system instructions, user/context payload, JSON schema, temperature/limits.
- `StructuredGenerationResult`: validated data, raw text reference, token usage, model, finish reason.
- `TextGenerationInput/Result`: for controlled text generation where structured output is not required.

### 4.2 Provider Registry

- `AIProviderRegistry` resolves provider by config (`AI_PROVIDER=gemini`).
- Genkit flows call the facade, not provider SDKs directly.
- Model selection is config-driven per flow (e.g., extraction vs. drafting).
- Fallback provider can be configured, but only to providers approved in environment config.

### 4.3 Gemini Implementation (Initial)

- Implemented as `GeminiProvider` using Genkit Google AI/Gemini plugin.
- Runs in Cloud Functions / server runtime only.
- API key/credentials loaded from secret manager/environment on server.
- Model IDs are configuration values (not hardcoded in UI).

## 5. Genkit Flow Catalog

| Flow | Purpose | Input | Output | Trigger |
|---|---|---|---|---|
| `extractCvProfileFlow` | Extract structured profile data from CV text | document text, target schema | structured profile proposal + confidence + warnings | document extraction task |
| `matchJobFlow` | Score and explain job fit | profile snapshot, job description, preferences | score, strengths, gaps, missing data, evidence refs | match task |
| `tailorCvFlow` | Draft tailored CV content | base CV/profile, job description, constraints | structured tailored CV sections + change notes | generation task |
| `generateCoverLetterFlow` | Draft cover letter | profile, job, tone, length | cover letter draft + evidence refs | generation task |
| `answerApplicationQuestionsFlow` | Draft question answers | profile, job, questions, prior answers | answers, missing facts, confidence flags | generation task |
| `summarizeJobFlow` | Normalize/summarize job posting | raw job text | structured summary (skills, responsibilities) | optional ingestion/match pre-step |

All flows:
- validate input schema;
- use versioned prompt templates;
- enforce structured output schema;
- record `ai_generation_runs`;
- return safe errors.

## 6. Prompt & Context Management

### 6.1 Prompt Versioning
- Prompts stored as code-managed templates (e.g., `src/modules/ai/prompts/<flow>/v1.ts`).
- Each run stores `prompt_version`.
- Prompt changes require tests/evaluation before promotion.

### 6.2 Context Assembly
Context is assembled server-side by the domain service:

- **Profile context:** canonical profile snapshot (not whole DB).
- **Document context:** extracted CV text/structured sections; size-limited.
- **Job context:** normalized title/company/description/requirements.
- **User constraints:** tone, language, length, target role.
- **Policy context:** "do not fabricate", "mark missing facts", "cite evidence refs".

Only minimum necessary data is sent to the model.

### 6.3 Evidence References
Outputs include references to source facts (e.g., `profile.workExperience[1]`, `cv.education[0]`). This supports UI highlighting and auditability.

## 7. Guardrails Against Fabrication

### 7.1 Input/Prompt Guardrails
- System instruction: "Use only provided candidate data. Do not invent employers, dates, degrees, skills, certifications, metrics, or responsibilities."
- Require output fields: `missingFacts`, `needsUserInput`, `evidenceRefs`.
- For questions with missing info, model must produce a placeholder answer draft only when safe, or set `needsUserInput=true`.

### 7.2 Output Validation
- JSON schema validation (required fields, types, enums).
- Business-rule validation:
  - evidence refs must point to known input sections;
  - no "unknown" skills added to canonical profile without user confirmation;
  - generated claims flagged when not traceable to evidence.

### 7.3 Human Review
- All generated artifacts are saved as `draft`.
- UI shows "AI-generated draft" label and missing-fact prompts.
- User edits and explicitly approves before submission.
- Approval event recorded in `application_approvals` and `audit_events`.

## 8. Workflow Details

### 8.1 CV Extraction Workflow

1. Worker loads document metadata and file from Cloud Storage.
2. Text extraction/parsing step produces clean text (PDF/DOCX parser).
3. `extractCvProfileFlow` converts text to structured profile proposal.
4. Result stored in `document_extractions` with confidence/warnings.
5. User reviews diff against current profile.
6. User applies selected fields; profile snapshot created.

**Safety:** extraction is a proposal, never an automatic overwrite.

### 8.2 Job Match Workflow

1. Worker loads profile snapshot + job record.
2. `matchJobFlow` returns score/verdict/strengths/gaps/missing data.
3. Service validates evidence refs and stores `job_matches`.
4. UI displays explanation and gaps.

**Scoring policy:** score is advisory. The explanation must show evidence and gaps.

### 8.3 Tailored CV & Cover Letter Workflow

1. User selects job + base CV + options.
2. Service creates generation run and enqueues task.
3. Worker assembles context (profile snapshot, base CV, job).
4. `tailorCvFlow` and/or `generateCoverLetterFlow` produce drafts.
5. Draft artifacts saved as versioned records + storage files.
6. User edits in UI; final approval creates approved artifact version.

**Constraints:** no new experience; rephrase/prioritize existing facts only.

### 8.4 Application Question Answering Workflow

1. User provides application questions (paste/import/manual entry).
2. `answerApplicationQuestionsFlow` drafts answers per question.
3. Each answer includes `needsUserInput` and `missingFacts`.
4. User completes missing facts or edits answer.
5. Approved answers are included in submission package.

## 9. Error Handling & Retries

- **Transient model errors/timeouts:** retry with exponential backoff via Cloud Tasks.
- **Schema validation failure:** one automatic repair attempt (re-prompt with schema error), then mark run failed.
- **Input too large:** chunk/summarize source document with deterministic pre-processing; record truncation metadata.
- **Provider unavailable:** mark run failed with safe message; allow manual retry; optional fallback provider if configured.
- **Idempotency:** generation task key = `application_id + artifact_type + input_hash + prompt_version`.

## 10. Observability & Evaluation

### 10.1 Runtime Observability
- Genkit tracing/metrics enabled in server environment.
- Log correlation IDs: user_id, application_id, run_id, task_id.
- Track token usage, latency, failure rates, retry counts.

### 10.2 Quality Evaluation
- Golden test set for extraction/matching/drafting prompts.
- Offline evaluation checks:
  - schema validity rate
  - fabrication/unsupported-claim rate
  - missing-fact detection rate
  - user edit distance (proxy)
- Prompt/version changelog maintained in repo.

## 11. Security & Privacy Controls

- No AI keys in frontend.
- PII minimization in prompts.
- Do not use user data for model training by default; use provider settings that align with this policy where available.
- Secrets in secret manager.
- Audit all AI runs and user approvals.
- Redact sensitive fields from logs.

## 12. Configuration

Environment/server config (examples):
- `AI_PROVIDER=gemini`
- `AI_MODEL_EXTRACTION=...`
- `AI_MODEL_MATCHING=...`
- `AI_MODEL_GENERATION=...`
- `AI_MAX_INPUT_CHARS=...`
- `AI_TIMEOUT_MS=...`
- `AI_ENABLE_FALLBACK=false`

All config is server-side and environment-specific.
