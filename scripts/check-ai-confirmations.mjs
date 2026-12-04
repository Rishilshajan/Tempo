// TEMPO-009 Phase 5 - Real proposal/confirmation/task handlers, with owner-isolated in-memory transactions.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { getFunctionName } from "convex/server";
import { randomUUID } from "node:crypto";
import { db, records, context, functions as tasks } from "./check-task-handlers.mjs";
const RealDate = Date;
let now = RealDate.parse("2026-12-04T12:00:00Z");
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } };
const env = { key: process.env.GEMINI_API_KEY, enabled: process.env.TEMPO_AI_ENABLED };
process.env.GEMINI_API_KEY = "synthetic-confirmation-key"; process.env.TEMPO_AI_ENABLED = "true";
const compile = async path => {
  const bundle = await build({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", packages: "external", write: false });
  const module = { exports: {} }; new Function("require", "module", "exports", bundle.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports); return module.exports;
};
const proposals = await compile("convex/ai/proposals.ts");
const confirmations = await compile("convex/ai/confirmations.ts");
const details = await compile("convex/taskDetails.ts");
const jobs = [];
let failScheduling = false;
const ctx = owner => {
  const result = { ...context(owner), scheduler: { async runAfter(ms, ref, args) { if (failScheduling) throw new Error("Synthetic schedule failure"); jobs.push({ ms, ref, args }); return "job"; }, async runAt() { return "job"; }, async cancel() {} } };
  result.runMutation = async (ref, args) => {
    if (args.config && args.name) return { ok: true };
    const name = getFunctionName(ref);
    if (name === "tasks:create") return tasks.create._handler(result, args);
    if (name === "taskDetails:updateTask") return details.updateTask._handler(result, args);
    throw new Error(`Unexpected nested mutation ${name}`);
  };
  return result;
};
const originalNormalize = db.normalizeId;
db.normalizeId = (table, value) => value.startsWith(`${table}-`) ? value : null;
const a = "phase5-normal-a", b = "phase5-normal-b";
const base = { title: "Reviewed proposal", description: "Keep description", priority: "medium", timezone: "UTC", schedule: { type: "flexible", dueDate: "2026-12-05" }, subtasks: [{ title: "Research" }], estimatedMinutes: 30 };
const prepare = async (payload, owner = a) => {
  const result = await proposals.prepare._handler(ctx(owner), { requestId: randomUUID(), source: "typed", payload: JSON.stringify(payload) });
  assert.equal(result.kind, "review"); return result.review;
};
const createDraft = (values = {}, domain) => prepare({ kind: "create", domain: domain ?? { by: "uncategorized" }, values: { ...base, ...values } });
const argsFor = review => ({ proposalId: review.proposalId, requestId: randomUUID(), confirmed: true, values: review.values, stepKeys: review.stepKeys, ...(review.editScope ? { editScope: review.editScope } : {}) });
const countTasks = () => [...records.keys()].filter(id => id.startsWith("tasks-")).length;
const countReceipts = () => [...records.keys()].filter(id => id.startsWith("aiConfirmations-")).length;
// Convex rolls back nested mutation writes with the parent; the fixture models that documented transaction boundary.
async function confirm(args, owner = a) {
  const before = structuredClone([...records]); const jobCount = jobs.length;
  try { return await confirmations.confirm._handler(ctx(owner), args); }
  catch (error) { records.clear(); for (const entry of before) records.set(...entry); jobs.length = jobCount; throw error; }
}
try {
  const before = countTasks();
  const draft = await createDraft(); assert.equal(countTasks(), before, "preparation never writes tasks");
  const args = argsFor(draft); args.values = { ...args.values, estimatedMinutes: 45 };
  const saved = await confirm(args); assert.equal(saved.kind, "create"); assert.equal(saved.replayed, false);
  assert.equal(countTasks(), before + 1); assert.equal(records.get(saved.taskId).estimatedMinutes, 45);
  assert.notEqual(records.get(saved.taskId).requestId, args.requestId); assert.notEqual(records.get(saved.taskId).requestId, draft.values.requestId);
  assert.equal(records.get(saved.taskId).description, "Keep description");
  assert.equal((await confirm(args)).replayed, true);
  assert.equal((await confirm({ ...args, requestId: randomUUID() })).taskId, saved.taskId, "one proposal cannot create twice with a new UUID");
  assert.equal(countTasks(), before + 1);
  await assert.rejects(() => confirm({ ...args, values: { ...args.values, title: "Different review" } }), /different details/);
  assert.deepEqual(await confirmations.status._handler(ctx(a), { proposalId: draft.proposalId }), { taskId: saved.taskId, kind: "create" });
  assert.equal(await confirmations.status._handler(ctx(b), { proposalId: draft.proposalId }), null);
  await assert.rejects(() => confirm(args, b), /unavailable/);
  await assert.rejects(() => confirm(args, null), /Sign in/);
  const another = await createDraft();
  await assert.rejects(() => confirm({ ...argsFor(another), requestId: args.requestId }), /different details/);
  await assert.rejects(() => confirm({ ...argsFor(another), confirmed: false }), /explicitly confirm/);
  await assert.rejects(() => confirm({ ...argsFor(another), requestId: "not-uuid" }), /explicitly confirm/);
  await assert.rejects(() => confirm({ ...argsFor(another), values: { ...another.values, title: " " } }), /title/i);
  const foreignDomain = await db.insert("domains", { ownerId: b, name: "Private", color: "green", icon: "layers", requestId: randomUUID() });
  await assert.rejects(() => confirm({ ...argsFor(another), values: { ...another.values, domainId: foreignDomain } }), /domain/i);
  await db.patch(saved.taskId, { title: "Changed after saved", updatedAt: now + 1 });
  now += 16 * 60_000; await proposals.removeExpired._handler(ctx(null), { id: draft.proposalId });
  assert.equal(await db.get(draft.proposalId), null);
  assert.equal((await confirm(args)).taskId, saved.taskId, "receipt replay survives proposal cleanup and later task edits");
  assert.equal(records.get(saved.taskId).title, "Changed after saved");
  await assert.rejects(() => confirm(argsFor(another)), /expired/);

  const editDraft = await prepare({ kind: "edit", target: { by: "id", value: saved.taskId }, changes: { priority: "high" } });
  const editArgs = argsFor(editDraft);
  const stepId = editDraft.expectedStepIds[0];
  await db.patch(stepId, { completedAt: now, scheduledDate: "2026-12-05" });
  await assert.rejects(() => confirm(editArgs), /changed/);
  const freshEdit = await prepare({ kind: "edit", target: { by: "id", value: saved.taskId }, changes: { priority: "high" } });
  const freshArgs = argsFor(freshEdit);
  freshArgs.values = { ...freshArgs.values, estimatedMinutes: 90 };
  const updated = await confirm(freshArgs); assert.equal(updated.kind, "edit"); assert.equal(updated.taskId, saved.taskId);
  assert.equal(records.get(saved.taskId).priority, "high"); assert.equal(records.get(saved.taskId).estimatedMinutes, 90);
  assert.equal(records.get(saved.taskId).description, "Keep description");
  assert.equal(records.get(stepId).completedAt, now); assert.equal(records.get(stepId).scheduledDate, "2026-12-05");
  assert.equal((await confirm(freshArgs)).replayed, true);
  await db.patch(saved.taskId, { title: "Later edit", lastEditRequestId: randomUUID(), updatedAt: now + 2 });
  assert.equal((await confirm(freshArgs)).replayed, true); assert.equal(records.get(saved.taskId).title, "Later edit");

  const rollbackDraft = await createDraft(); const taskCount = countTasks(), receipts = countReceipts();
  failScheduling = true;
  await assert.rejects(() => confirm(argsFor(rollbackDraft)), /Synthetic schedule failure/);
  failScheduling = false; assert.equal(countTasks(), taskCount); assert.equal(countReceipts(), receipts);
  assert.equal(records.get(rollbackDraft.proposalId).appliedTaskId, undefined);
  assert.equal((await confirm(argsFor(rollbackDraft))).replayed, false);

  now = RealDate.parse("2026-12-04T23:59:00Z");
  const midnight = await createDraft({ schedule: { type: "flexible", dueDate: "2026-12-04" } });
  now = RealDate.parse("2026-12-05T00:01:00Z");
  const midnightArgs = argsFor(midnight); midnightArgs.values = { ...midnightArgs.values, schedule: { type: "flexible", dueDate: "2026-12-06" } };
  assert.equal((await confirm(midnightArgs)).kind, "create", "review can correct an expired calendar date before save");
  assert.equal(jobs.some(job => job.ms === 7 * 24 * 60 * 60_000), true);
  console.log("PASS: Phase 5 reviewed create/edit, fresh ownership/snapshots/dates, durable replay/conflicts, preserved subtasks, expiry and atomic receipt rollback.");
} finally {
  globalThis.Date = RealDate; db.normalizeId = originalNormalize;
  if (env.key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = env.key;
  if (env.enabled === undefined) delete process.env.TEMPO_AI_ENABLED; else process.env.TEMPO_AI_ENABLED = env.enabled;
}
