// TEMPO-009 - Real proposal recovery after a lost response; no provider calls or task writes.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { db, records, context } from "./check-task-handlers.mjs";
const previous = { key: process.env.GEMINI_API_KEY, enabled: process.env.TEMPO_AI_ENABLED };
process.env.GEMINI_API_KEY = "synthetic-recovery-key"; process.env.TEMPO_AI_ENABLED = "true";
const bundled = await build({ entryPoints: ["convex/ai/proposals.ts"], bundle: true, platform: "node", format: "cjs", packages: "external", write: false });
const module = { exports: {} };
new Function("require", "module", "exports", bundled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { prepare, recover } = module.exports;
const ctx = owner => ({ ...context(owner), runMutation: async () => ({ ok: true }), scheduler: { async runAfter() { return "synthetic-job"; } } });
const values = { title: "Recovered Phase 5 draft", priority: "medium", timezone: "UTC", schedule: { type: "flexible", dueDate: "2099-01-01" }, estimatedMinutes: 30, subtasks: [{ title: "Review details" }] };
const originalNormalize = db.normalizeId;
db.normalizeId = (table, value) => value.startsWith(`${table}-`) ? value : null;
const requestId = randomUUID();
try {
  const prepared = await prepare._handler(ctx("recovery-a"), { requestId, source: "typed", payload: JSON.stringify({ kind: "create", values }) });
  assert.equal(prepared.kind, "review");
  const before = JSON.stringify([...records]);
  const result = await recover._handler(ctx("recovery-a"), { requestId });
  assert.equal(result.state, "ready"); assert.equal(result.response.proposal.kind, "review");
  assert.equal(result.response.proposal.review.values.title, values.title);
  assert.equal(result.response.proposal.review.reviewRequired, true); assert.equal(result.response.proposal.review.executable, false);
  assert.equal(JSON.stringify([...records]), before, "recovery is read-only, including task/proposal records");
  assert.deepEqual(await recover._handler(ctx("recovery-b"), { requestId }), { state: "missing" });
  await assert.rejects(() => recover._handler(ctx(null), { requestId }), /Sign in/);
  await assert.rejects(() => recover._handler(ctx("recovery-a"), { requestId: "invalid" }), /valid request/);
  process.env.TEMPO_AI_ENABLED = "false";
  assert.equal((await recover._handler(ctx("recovery-a"), { requestId })).state, "ready", "recovering a completed draft needs no enabled provider");
  process.env.TEMPO_AI_ENABLED = "true";
  await db.patch(prepared.review.proposalId, { expiresAt: Date.now() - 1 });
  const expired = await recover._handler(ctx("recovery-a"), { requestId });
  assert.equal(expired.response.kind, "clarification"); assert.match(expired.response.message, /expired/);
  await db.patch(prepared.review.proposalId, { expiresAt: Date.now() + 60_000, appliedTaskId: "tasks-already-saved" });
  assert.match((await recover._handler(ctx("recovery-a"), { requestId })).response.message, /already saved/);
  const pendingId = randomUUID();
  const pendingRow = await db.insert("aiRequests", { ownerId: "recovery-a", requestId: pendingId, status: "pending" });
  assert.deepEqual(await recover._handler(ctx("recovery-a"), { requestId: pendingId }), { state: "pending" });
  await db.patch(pendingRow, { status: "failed" });
  assert.deepEqual(await recover._handler(ctx("recovery-a"), { requestId: pendingId }), { state: "missing" });
  const taskId = await db.insert("tasks", { ...values, requestId: randomUUID(), ownerId: "recovery-a", status: "open", workDate: "2099-01-01", subtasks: [], subtasksNormalized: true });
  const editId = randomUUID();
  const edit = await prepare._handler(ctx("recovery-a"), { requestId: editId, source: "typed", payload: JSON.stringify({ kind: "edit", target: { by: "id", value: taskId }, changes: { priority: "high" } }) });
  assert.equal(edit.kind, "review");
  await db.patch(taskId, { title: "Changed in another tab" });
  const stale = await recover._handler(ctx("recovery-a"), { requestId: editId });
  assert.equal(stale.response.kind, "clarification"); assert.match(stale.response.message, /changed/);
  assert.ok(![...records.values()].some(row => row.title === "Recovered Phase 5 draft" && row.ownerId === "recovery-b"));
  console.log("PASS: lost-response recovery restores owned validated drafts without writes/provider calls; isolates users and handles pending, expired, applied and stale drafts.");
} finally {
  db.normalizeId = originalNormalize;
  for (const [name, value] of [["GEMINI_API_KEY", previous.key], ["TEMPO_AI_ENABLED", previous.enabled]]) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
}
