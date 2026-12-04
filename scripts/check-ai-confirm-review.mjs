// TEMPO-009 Phase 5 - Independent TPE tests: real confirmation, proposal and task handlers; no network.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { getFunctionName } from "convex/server";
import { db, records, context, functions, steps } from "./check-task-handlers.mjs";
const originalDate = Date;
let now = originalDate.parse("2026-12-04T10:00:00Z");
globalThis.Date = class extends originalDate { constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; } };
const originalEnv = { key: process.env.GEMINI_API_KEY, enabled: process.env.TEMPO_AI_ENABLED };
process.env.GEMINI_API_KEY = "synthetic-confirm-review-key"; process.env.TEMPO_AI_ENABLED = "true";
const normalize = db.normalizeId;
db.normalizeId = (table, id) => id.startsWith(`${table}-`) ? id : null;
async function load(path) {
  const compiled = await build({ entryPoints: [path], bundle: true, platform: "node", format: "cjs", packages: "external", write: false });
  const module = { exports: {} };
  new Function("require", "module", "exports", compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
  return module.exports;
}
const confirmations = await load("convex/ai/confirmations.ts");
const proposals = await load("convex/ai/proposals.ts");
const details = await load("convex/taskDetails.ts");
const helpers = await load("convex/ai/proposalHelpers.ts");
const owner = "confirm-review-a", other = "confirm-review-b";
let saves = 0, failReceipt = false;
const originalInsert = db.insert;
db.insert = async (table, value) => {
  if (table === "aiConfirmations" && failReceipt) throw new Error("Synthetic receipt failure");
  return originalInsert(table, value);
};
function ctx(identity = owner) {
  const result = { ...context(identity), runMutation: async (ref, args) => {
    if (args.name && args.config) return { ok: true, retryAfter: 0 };
    const name = getFunctionName(ref);
    if (name === "tasks:create") { saves++; return functions.create._handler(result, args); }
    if (name === "taskDetails:updateTask") { saves++; return details.updateTask._handler(result, args); }
    throw new Error(`Unexpected nested write ${name}`);
  } };
  return result;
}
// Convex guarantees atomicity/OCC. The harness serializes transactions and rolls back simulated nested writes on failure.
let chain = Promise.resolve();
function atomic(handler, identity, args) {
  const operation = chain.then(async () => {
    const snapshot = structuredClone([...records]);
    try { return await handler(ctx(identity), args); }
    catch (error) { records.clear(); for (const [id, row] of snapshot) records.set(id, row); throw error; }
  });
  chain = operation.catch(() => {}); return operation;
}
const base = () => ({ title: "Reviewed creation", description: "Keep reviewed description", priority: "medium", timezone: "UTC", schedule: { type: "flexible", dueDate: "2026-12-05" }, subtasks: [{ title: "Research" }, { title: "Review" }] });
async function prepare(proposal, identity = owner) {
  const result = await atomic(proposals.prepare._handler, identity, { requestId: randomUUID(), source: "typed", payload: JSON.stringify(proposal) });
  assert.equal(result.kind, "review", JSON.stringify(result)); return result.review;
}
function args(review, values = review.values, overrides = {}) {
  return { proposalId: review.proposalId, requestId: randomUUID(), confirmed: true, values, stepKeys: review.stepKeys, ...(review.editScope ? { editScope: review.editScope } : {}), ...overrides };
}
const confirm = (input, identity = owner) => atomic(confirmations.confirm._handler, identity, input);
const taskCount = () => [...records.values()].filter(row => row._id.startsWith("tasks-") && row.ownerId === owner).length;
const taskSnapshot = () => JSON.stringify([...records].filter(([id]) => /^(tasks|subtasks|activity|taskSeries)-/.test(id)));
try {
  let review = await prepare({ kind: "create", values: base() });
  const before = taskCount(); const initial = args(review);
  await assert.rejects(() => confirm(initial, null), /Sign in/);
  await assert.rejects(() => confirm(initial, other), /unavailable/);
  await assert.rejects(() => confirm({ ...initial, confirmed: false }), /explicitly confirm/);
  assert.equal(taskCount(), before, "inspection and rejected confirmation never create a task");
  const editedValues = { ...review.values, title: "User edited title", estimatedMinutes: 45 };
  const request = args(review, editedValues);
  const result = await confirm(request);
  assert.equal(result.replayed, false); assert.equal(result.kind, "create");
  const created = records.get(result.taskId);
  assert.equal(created.title, "User edited title"); assert.equal(created.estimatedMinutes, 45);
  assert.equal(created.description, base().description); assert.equal(steps(result.taskId).length, 2);
  assert.notEqual(created.requestId, request.requestId); assert.notEqual(created.requestId, review.values.requestId);
  const saveCount = saves;
  await db.patch(result.taskId, { title: "Changed later outside AI" });
  assert.equal((await confirm(request)).taskId, result.taskId);
  assert.equal((await confirm({ ...request, requestId: randomUUID() })).replayed, true);
  assert.equal(saves, saveCount); assert.equal(records.get(result.taskId).title, "Changed later outside AI");
  await assert.rejects(() => confirm({ ...request, values: { ...request.values, title: "Different replay" } }), /different details/);
  await assert.rejects(() => confirm({ ...request, requestId: randomUUID(), values: { ...request.values, title: "Different replay" } }), /different details/);
  await db.patch(review.proposalId, { expiresAt: now - 1 });
  await proposals.removeExpired._handler(ctx(), { id: review.proposalId });
  assert.equal(records.has(review.proposalId), false);
  assert.equal((await confirm(request)).replayed, true, "lost response retries survive proposal expiry/deletion");
  assert.equal((await confirmations.status._handler(ctx(), { proposalId: review.proposalId })).taskId, result.taskId);
  assert.equal(await confirmations.status._handler(ctx(other), { proposalId: review.proposalId }), null);
  const another = await prepare({ kind: "create", values: base() });
  await assert.rejects(() => confirm(args(another, another.values, { requestId: request.requestId })), /different details/);

  review = await prepare({ kind: "create", values: base() });
  const expiredArgs = args(review);
  await db.patch(review.proposalId, { expiresAt: now - 1 });
  await assert.rejects(() => confirm(expiredArgs), /expired/);
  review = await prepare({ kind: "create", values: base() });
  await assert.rejects(() => confirm(args(review, { ...review.values, schedule: { type: "flexible", dueDate: "2026-12-03" } })), /today|future/);
  const foreignDomain = await db.insert("domains", { ownerId: other, name: "Private", color: "green", icon: "layers", requestId: randomUUID() });
  await assert.rejects(() => confirm(args(review, { ...review.values, domainId: foreignDomain })), /domain/);
  const frozen = taskSnapshot(); failReceipt = true;
  await assert.rejects(() => confirm(args(review)), /Synthetic receipt failure/);
  failReceipt = false; assert.equal(taskSnapshot(), frozen, "receipt failure rolls back nested task/subtask/activity writes");
  const concurrent = args(review);
  const pair = await Promise.all([confirm(concurrent), confirm(concurrent)]);
  assert.equal(pair[0].taskId, pair[1].taskId); assert.equal(pair.filter(item => !item.replayed).length, 1);

  const domain = await db.insert("domains", { ownerId: owner, name: "Product", color: "green", icon: "layers", requestId: randomUUID() });
  const target = await functions.create._handler(ctx(), { ...base(), domainId: domain, requestId: randomUUID() });
  const originalSteps = steps(target); await db.patch(originalSteps[0]._id, { completedAt: now });
  review = await prepare({ kind: "edit", target: { by: "id", value: target }, changes: { priority: "high" } });
  const editRequest = args(review, { ...review.values, estimatedMinutes: 60 });
  await confirm(editRequest);
  assert.equal(records.get(target).priority, "high"); assert.equal(records.get(target).estimatedMinutes, 60);
  assert.equal(records.get(target).description, base().description);
  assert.deepEqual(steps(target).map(step => step._id), originalSteps.map(step => step._id));
  assert.equal(steps(target)[0].completedAt, now);
  review = await prepare({ kind: "edit", target: { by: "id", value: target }, changes: { title: "Stale proposal" } });
  await db.patch(target, { description: "New outside description" });
  await assert.rejects(() => confirm(args(review)), /changed/);
  assert.equal(records.get(target).description, "New outside description");
  review = await prepare({ kind: "edit", target: { by: "id", value: target }, changes: { title: "Step stale" } });
  await db.patch(steps(target)[1]._id, { title: "Externally changed step" });
  await assert.rejects(() => confirm(args(review)), /changed/);

  const recurring = await functions.create._handler(ctx(), { ...base(), requestId: randomUUID(), recurrence: { frequency: "daily", interval: 1, unit: "day", end: { type: "count", count: 3 } } });
  const oldSeries = records.get(recurring).seriesId;
  review = await prepare({ kind: "edit", target: { by: "id", value: recurring }, editScope: "future", changes: { priority: "high" } });
  await assert.rejects(() => confirm(args(review, review.values, { editScope: "this" })), /scope changed/);
  await confirm(args(review));
  const newSeries = records.get(recurring).seriesId;
  assert.notEqual(newSeries, oldSeries); assert.equal(records.get(oldSeries).active, false);
  assert.equal(records.get(newSeries).template.priority, "high");
  review = await prepare({ kind: "edit", target: { by: "id", value: recurring }, editScope: "future", changes: { title: "Series stale" } });
  await db.patch(newSeries, { nextOrdinal: 99 });
  await assert.rejects(() => confirm(args(review)), /changed/);

  // If midnight passes while review is open, corrected final dates are validated instead of rejected stored dates.
  now = originalDate.parse("2026-12-04T23:59:00Z");
  review = await prepare({ kind: "create", values: { ...base(), schedule: { type: "flexible", dueDate: "2026-12-04" } } });
  now += 2 * 60_000;
  const repaired = await confirm(args(review, { ...review.values, schedule: { type: "flexible", dueDate: "2026-12-06" } }));
  assert.equal(records.get(repaired.taskId).schedule.dueDate, "2026-12-06");

  // A pre-existing manual task using the server execution ID is rejected, never mistaken for the proposed save.
  review = await prepare({ kind: "create", values: { ...base(), schedule: { type: "flexible", dueDate: "2026-12-06" } } });
  const hex = helpers.fingerprint({ namespace: "tempo-ai-confirm-v1", ownerId: owner, proposalId: review.proposalId });
  const executionId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  await functions.create._handler(ctx(), { ...base(), schedule: { type: "flexible", dueDate: "2026-12-06" }, requestId: executionId });
  await assert.rejects(() => confirm(args(review)), /identifier.*already in use/);
  console.log("PASS: independent confirmation auth, explicit approval, final edits, durable one-proposal idempotency, stale/expired/date/domain guards, preserved steps and atomic rollback.");
} finally {
  globalThis.Date = originalDate; db.insert = originalInsert;
  if (normalize === undefined) delete db.normalizeId; else db.normalizeId = normalize;
  if (originalEnv.key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalEnv.key;
  if (originalEnv.enabled === undefined) delete process.env.TEMPO_AI_ENABLED; else process.env.TEMPO_AI_ENABLED = originalEnv.enabled;
}
