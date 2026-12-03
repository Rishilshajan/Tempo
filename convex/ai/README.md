# TEMPO-009 — Phase 1 foundation

This is the backend foundation, not a released assistant UI. No task/domain tools,
task writes, microphone capture, spoken replies, conversation history or briefings
are implemented here. Typed, pasted and future voice transcripts share one text
contract. Future writes must use existing forms, validation and explicit review.

## Ownership and flow

- `src/lib/validation/ai.ts`: strict shared request and response schemas.
- `config.ts`: backend-only switch, approved model and bounded quota settings.
- `status.ts`: authenticated, reactive availability query with no secret fields.
- `assistant.ts`: Node action authenticates, validates, reserves, calls and finishes.
- `provider.ts`: one Gemini call through Convex Agent, structured output, no tools,
  no thread/history writes, no automatic retries, 20-second abort, 1,024 output tokens.
- `usage.ts`: transactional Rate Limiter component, Pacific-day counters,
  owner/request deduplication, 45-second active-request lease and crash recovery.
- `contracts.ts`: Convex argument/result validators.
- `../convex.config.ts`: registers Agent and Rate Limiter components. Agent owns
  future conversation persistence; do not add a parallel custom message table.

`ai/status:availability` and `ai/assistant:request` require authentication. Request
arguments are `{ requestId: UUID, text: string, source: "typed"|"pasted"|"voice" }`.
No owner ID, model, prompt instructions, tools or API key can be supplied by clients.
Only `answer` and `clarification` outputs exist in Phase 1. Render messages as text,
never executable markup. Caller retains input on failure and explicitly retries
with a new UUID; reusing an ID returns DUPLICATE, not another model call. Results
are not cached in Phase 1, so a lost response is not replayable.

## Backend configuration

Configure secrets on the **Convex deployment**, not only in Next.js `.env` files.
Keep `GEMINI_API_KEY` out of client bundles, logs and source control.

| Variable | Default / supported value |
| --- | --- |
| `GEMINI_API_KEY` | Required backend secret |
| `TEMPO_AI_ENABLED` | Only exact `true` enables requests; otherwise disabled |
| `TEMPO_AI_MODEL` | `gemini-3.5-flash-lite`; other models fail closed |
| `TEMPO_AI_REQUESTS_PER_MINUTE` | 10; integer 1–10 |
| `TEMPO_AI_REQUESTS_PER_DAY` | 400; integer 1–400 |
| `TEMPO_AI_TOKENS_PER_MINUTE` | 100000; integer 1–100000 |

Limits are **per Convex deployment**. If dev and production share a Google project,
divide its quota between them. Development is configured with 2 starts/minute,
20 requests/Pacific day and 10000 token refill/minute. Production AI is not enabled
by Phase 1. The API key does not reveal billing tier; no paid-provider fallback or
automatic model upgrade exists. Calls elsewhere in the Google project consume
the same provider allowance and are outside these counters.

Requests use capacity-one token buckets to avoid bursts; each owner also has a
5/minute limit and 100/Pacific-day ceiling. Each admitted model call reserves a
conservative 40000-token allowance, including system/schema/input/output overhead.
The token bucket capacity is at least 40000, so low refill settings can accept one
request then require a longer wait. Tokens refill continuously, not at wall-clock
minute boundaries. Failed/time-out calls consume reservations and daily counts;
rejected reservations roll back atomically. There are no unmetered SDK retries.

Daily counters reset by America/Los_Angeles date, including DST. The feature switch
is checked before reservation and again before provider dispatch; it cannot cancel
a request already sent. Authentication/invalid input/disabled configuration fail
before external work. Provider errors expose a fixed message/code and safe error
type/status diagnostics, never raw response bodies, URLs, prompts or credentials.

## Storage and verification

`aiUsageState` contains one shared counter and one count/lease per AI user;
`aiRequests` stores only owner, UUID, model, status, token counts, safe failure code
and expiry. It stores no prompt, transcript or response. Metadata expires after
seven days through per-request scheduled cleanup, without a table-scan cron.
Abandoned pending requests become failed after 45 seconds. Completion/expiry only
releases the matching lease, never a newer request's lock. No task tables are read
or written during Phase 1.

Run `node scripts/check-ai-foundation.mjs`, `npm run ci`, `npm run lint` and
`npm run build`. Offline checks exercise real handlers and Rate Limiter component
logic with a transaction harness; they do not emulate distributed OCC. Live smoke
testing must target development with a synthetic identity and instruction, then
verify duplicate suppression and no task writes. Never expose a public auth bypass
or deploy real task test fixtures for a connection test.

The single function/caller inventory remains root `code-map.md` (local, Git-ignored).
