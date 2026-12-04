# TEMPO-009 — Workspace assistant (Phases 1–5)

The assistant supports typed/pasted instructions, bounded owner-only workspace lookup, and validated task proposals. The chat UI presents complete drafts with Create task / Apply changes buttons that explicitly save the displayed values in one click. Edit draft optionally opens the shared form. Both paths use the same authoritative confirmation mutation. Microphone capture, spoken replies, persisted conversation history and briefings remain future work.

## Ownership and flow

- `src/lib/validation/ai.ts`: strict shared request and response schemas.
- `config.ts`: backend-only switch, approved model and bounded quota settings.
- `status.ts`: authenticated, reactive availability query with no secret fields.
- `assistant.ts`: Node action authenticates, validates, reserves, calls and finishes.
- `provider.ts`: at most two structured Agent/Gemini calls (512 planner + 4096 response output tokens), one shared 20-second abort, no automatic retries/history writes.
- `workspace.ts`: internal authenticated owner-only indexed lookup; up to8 tasks/50 domains, normalized subtasks, partial-context disclosure.
- `usage.ts`: transactional Rate Limiter component, Pacific-day counters,
  owner/request deduplication, 45-second active-request lease and crash recovery.
- `contracts.ts`: Convex argument/result validators.
- `../convex.config.ts`: registers Agent and Rate Limiter components. Agent owns
  future conversation persistence; do not add a parallel custom message table.

`ai/status:availability` and `ai/assistant:request` require authentication. Request
arguments are `{ requestId: UUID, text: string, source: "typed"|"pasted"|"voice", timezone?: IANA }`. Timezone is a validated client hint; server time anchors relative dates.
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

The project provider-start bucket has capacity two and reserves two slots per message; the owner bucket has capacity one. Each owner also has a
5-message/minute limit and 100-message/Pacific-day ceiling. Each admitted roundtrip reserves a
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

## Phase 2: proposals, validation and workspace boundaries

`ai/proposals:prepare` accepts `{requestId: UUID, payload: JSON string, source}`.
It authenticates and checks AI availability, then validates at most 32000 input
characters with strict shared `ai-proposal.ts` schemas. Neither owner IDs nor task
runtime fields (status/progress/metadata) are accepted. It makes no Gemini calls.

- Create payload: `{kind:"create", values:{title,priority,schedule,timezone,...},
  domain?:{by:"id"|"name",value}|{by:"uncategorized"}, questions?:[]}`.
  Optional form fields follow the existing task schema; missing required fields
  return clarification. Relative/ambiguous date strings are not valid timestamps.
- Edit payload: `{kind:"edit",target:{by:"id"|"title",value},changes:{...},
  domain?,editScope?:"this"|"future",subtaskChanges?:[],questions?:[]}`.
  Only fields explicitly present are changed. Null clears optional description,
  estimate or recurrence; Uncategorized explicitly clears the domain.
- Subtask edits are granular `{op:"add",title,dueDate?}`, `{op:"update",key,
  title?,dueDate?:string|null}` or `{op:"remove",key}`. Unmentioned steps retain
  their identity/order/completion state. Cross-task or repeated keys are rejected.
- Outstanding questions always return clarification rather than a ready draft.
  Language extraction/ambiguity detection belongs to the later model integration;
  Phase 2 does not pretend to infer intent from resolved numeric dates.

Every title query uses `tasks.by_ownerId_and_title` with authenticated owner ID.
Titles must match exactly and uniquely; duplicated/truncated results require an
explicit task ID. Domain-name lookup reads at most 51 rows from that owner's
`by_ownerId` index; <=50 are matched with normalized case-insensitive equality.
More domains, duplicate names or no matches require explicit selection. This is
never an all-users/consolidated-domain lookup. ID lookups check ownership before
exposing values, and only owned candidates are returned. Review records are keyed
by owner and request UUID; one user cannot inspect another user's draft.

Creation reuses `createTaskSchema`; edits reuse `editTaskSchema`, including the
existing exception for untouched historical dates. Recurring edits must explicitly
choose occurrence scope; changing recurrence requires future scope. Completed
tasks cannot have schedule/timezone changed until reopened. Validation is repeated
when review opens, including dates that become invalid after local midnight.

Ready values live only in `aiProposals`, expire after 15 minutes and are cleaned up
by a scheduled bounded deletion. This table stores validated draft content for
review, unlike Phase 1's content-free request ledger. It is not conversation history.
There are no task, subtask, domain, activity or reminder writes. Reusing a UUID with
the same canonical proposal/source returns the existing draft without extending
expiry; a different payload is a conflict. SHA-256 fingerprints capture the complete
target task, actual normalized subtasks, selected domain and managed series for
future-scope edits. Changed/deleted/foreign references or expired proposals cannot
be treated as ready. Proposal preparation is independently limited per user to a
10/minute token bucket (capacity 2) and 100 per fixed 24-hour limiter window.

`ai/proposals:inspect` is a mutation-shaped read/revalidation, because checks use
fresh server time; it does not approve or execute anything. It remains available
for owned drafts while new proposal preparation is paused. Every ready result says
`reviewRequired:true, executable:false`. There is intentionally no confirm/apply
endpoint. A later save workflow must revalidate ownership, snapshots, fields and
explicit confirmation atomically at the task-write boundary; an earlier inspect
result is not an authorization token and must not be trusted as one.

Modules: `proposalContracts.ts` (storage/wire validators), `proposalHelpers.ts`
(ownership/resolution/fingerprints), `proposalValidation.ts` (shared task rules and
preserving merges), `proposals.ts` (review lifecycle). No changes to Phase 1 model
output or model-facing tools were made. UI, extraction and voice capture remain
later phases. Run `node scripts/check-ai-proposals.mjs` for the multi-user, strict
validation, retry, preservation, stale-data and expiry regression checks.

## Phase 4: scoped lookup and review-only drafts

The planner classifies requests; unrelated questions receive a Tempo redirect. Help/greetings need no workspace read. Applicable requests select owner-filtered title, working-date, flexible-deadline or recent-task indexes. Lookup returns bounded parent-task snapshots and their normalized subtasks. Flexible deadline selection is not a fixed-calendar overlap search; subtask-only cross-workspace date searches require a named parent task rather than scanning other users' subtasks.

The second model result is structured and untrusted. Reference links are filtered against retrieved tasks. Create/edit intent without a validated proposal cannot return a success claim. Ambiguous duplicate titles require selection. Extracted proposals use existing prepare/inspect ownership, task/date validation, merge-preservation, snapshot and expiry checks. No confirm/apply endpoint was added. Edit reviews include original values/domain for before/after presentation.

Quota accounting reserves two project provider-start slots and two project daily slots for each admitted chat roundtrip (including one-call outcomes; no refund). Configured project10 starts/min and400 starts/day therefore admit at most5 two-call roundtrips/min and200/day; per-user5 roundtrips/min and100/day remain additional caps. Development2 starts/min and20/day are at most1 roundtrip/min and10/day; the existing10000 token refill/min with40000 reservation can still impose a longer cooldown. These are application safeguards, not a promise of provider availability. Both calls' prompt/instruction/schema UTF-8 budgets are bounded to28000 bytes total, leaving reservation headroom for capped outputs and SDK framing.

Chat retains only bounded session-local history. Clarification choices/request changes prefill input; never auto-submit or authorize writes. Review labels drafts not saved, shows before/after, edit scope and expiry, and offers discard. Earlier draft controls cannot revise a newer draft; discarded drafts do not resurrect earlier context. Large omitted context requires clarification rather than guessing.

Offline tests: check-ai-foundation, check-ai-proposals, check-ai-interface, check-ai-preview, check-ai-workspace-review and check-ai-workspace-lookup. Semantic scope/grounding still depends partly on model behavior; server ownership and absence of task-write APIs are hard boundaries. Production activation is separate.

## Phase 5: explicit reviewed saving

Draft-card Review actions read an owner-only receipt and inspect a fresh proposal. Inspection is not approval. The shared form initializes proposed values, preserves original validation baseline/subtask identities, locks the reviewed recurrence scope and permits user field edits. Its final Create task / Apply changes button calls confirmations.confirm with confirmed:true, actual submitted values, step keys and a stable retry UUID. Enter in an AI-review input cannot implicitly save; keyboard activation of the final button remains valid. Chat and pasted approval text never call confirmation.

confirmations.ts authenticates, checks final fields, ownership, original task/subtask/series/domain snapshots, expiry and fixed scope; it reuses tasks.create/taskDetails.updateTask via nested transactional mutation calls. Task save, proposal applied marker and aiConfirmations receipt are one transaction. Receipts are owner/proposal/request-bound and retain final-input fingerprints for7days. Same payload replay returns the original task even after task changes or proposal expiry/deletion; a changed payload conflicts. A proposal can apply only once. status supports lost-response recovery without reapplying. Existing generation quotas/Gemini availability do not gate saving a valid owned reviewed draft.

The UI preserves failed form edits, rejects stale reviews and suppresses late account/session callbacks. Confirmed receipt replaces the draft card with success and Open task. Saved/discarded context blocks resurrection of earlier drafts. No confirmation capability is exposed to model tools. All writes still require authenticated server ownership and existing task validation.

Tests: check-ai-confirmations (normal real-handler cases), independent check-ai-confirm-review (adversarial/rollback/idempotency/recurrence), check-ai-review-ui (actual controller/form prefills/final-button behavior). These supplement existing Phase1-4 suites. Physical browser/mobile verification and production activation are separate acceptance steps.

Single-click refinement: review the visible draft card, then Create task / Apply changes saves those exact values directly. Edit draft is an optional path to modify fields first. Both share server validation, snapshot checks, receipt recovery and stable retry identifiers; no extra approval dialog or mandatory second form click is added. Generation and chat messages still cannot invoke confirmation.
