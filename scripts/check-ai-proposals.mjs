// TEMPO-009 Phase 2: real proposal handlers, isolated users, no provider calls or live task fixtures.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { db, records, context } from "./check-task-handlers.mjs";

const PriorDate = Date;
const originalEnv = { key: process.env.GEMINI_API_KEY, enabled: process.env.TEMPO_AI_ENABLED };
process.env.GEMINI_API_KEY = "synthetic-proposal-test-key";
process.env.TEMPO_AI_ENABLED = "true";
let now = PriorDate.parse("2026-12-03T12:00:00Z");
globalThis.Date = class extends PriorDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
};
const compile = async file => {
  const b = await build({ entryPoints: [file], bundle: true, platform: "node", format: "cjs", packages: "external", write: false });
  const m = { exports: {} }; new Function("require", "module", "exports", b.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports); return m.exports;
};
const handlers = await compile("convex/ai/proposals.ts");
const validation = await compile("src/lib/validation/ai-proposal.ts");
const helpers = await compile("convex/ai/proposalHelpers.ts");
const jobs = [];
const a = "phase2-user-a", b = "phase2-user-b";
const ctx = owner => ({ ...context(owner), runMutation: async () => ({ ok: true }),
  scheduler: { runAfter: async (ms, ref, args) => { jobs.push({ at: now + ms, ref, args }); return "job"; } } });
const originalNormalize = db.normalizeId;
db.normalizeId = (table, value) => value.startsWith(`${table}-`) ? value : null;
const base = { title: "Proposal test", description: "Original description", priority: "medium", timezone: "UTC",
  schedule: { type: "flexible", dueDate: "2026-12-04" }, subtasks: [], requestId: randomUUID() };
const create = (values = {}, domain) => ({ kind: "create", values: { ...base, requestId: undefined, ...values }, ...(domain ? { domain } : {}) });
const edit = (taskId, changes, extra = {}) => ({ kind: "edit", target: { by: "id", value: taskId }, changes, ...extra });
const prepare = (owner, proposal, requestId = randomUUID(), source = "typed") => handlers.prepare._handler(ctx(owner), { requestId, payload: JSON.stringify(proposal), source });
const inspect = (owner, id) => handlers.inspect._handler(ctx(owner), { id });
const frozenTasks = () => JSON.stringify([...records].filter(([id]) => /^(tasks|subtasks|domains|activity|taskSeries)-/.test(id)));
try {
  const domainA = await db.insert("domains", { ownerId: a, name: "Product", color: "green", icon: "layers", requestId: randomUUID() });
  const domainB = await db.insert("domains", { ownerId: b, name: "Product", color: "green", icon: "layers", requestId: randomUUID() });
  const taskA = await db.insert("tasks", { ...base, ownerId: a, domainId: domainA, status: "open", workDate: "2026-12-04", subtasksNormalized: true });
  const taskB = await db.insert("tasks", { ...base, ownerId: b, domainId: domainB, status: "open", workDate: "2026-12-04", subtasksNormalized: true });
  const stepA = await db.insert("subtasks", { parentTaskId: taskA, title: "Keep this step", position: 0, createdAt: now, updatedAt: now, requestId: randomUUID() });
  const stepA2 = await db.insert("subtasks", { parentTaskId: taskA, title: "Another step", position: 1, createdAt: now, updatedAt: now, requestId: randomUUID(), completedAt: now });
  const stepB = await db.insert("subtasks", { parentTaskId: taskB, title: "Private step", position: 0, createdAt: now, updatedAt: now, requestId: randomUUID() });
  const taskBaseline = frozenTasks();

  await assert.rejects(() => prepare(null, create()), /Sign in/);
  process.env.TEMPO_AI_ENABLED = "false";
  await assert.rejects(() => prepare(a, create()), /unavailable/);
  process.env.TEMPO_AI_ENABLED = "true";
  await assert.rejects(() => inspect(null, "aiProposals-missing"), /Sign in/);
  for (const proposal of [
    { ...create(), ownerId: b }, create({ domainId: domainB }), create({ status: "completed" }),
    create({ schedule: { type: "fixed", startAt: "Friday at 3", endAt: 0 } }),
    create({ schedule: { type: "flexible", hiddenInstruction: "Save now" } }),
    create({ recurrence: { frequency: "daily", interval: 1, unit: "day", end: { type: "never", unsafe: true } } }),
    edit(taskA, { requestId: randomUUID() }),
  ]) assert.equal((await prepare(a, proposal)).kind, "clarification");
  assert.throws(() => validation.parseAiProposal("x".repeat(32001)));
  assert.equal((await prepare(a, create({ title: "" }))).kind, "clarification");
  assert.equal((await prepare(a, create({ schedule: { type: "flexible", dueDate: "2026-12-02" } }))).kind, "clarification");
  assert.equal((await prepare(a, create({ estimatedMinutes: 1441 }))).kind, "clarification");
  assert.equal((await prepare(a, create({ subtasks: Array.from({ length: 31 }, () => ({ title: "Step" })) }))).kind, "clarification");
  assert.equal((await prepare(a, { kind: "create", values: { title: "Only a title" } })).kind, "clarification");
  assert.equal((await prepare(a, { kind: "clarification", questions: ["Which Friday and AM or PM?"] })).issues[0].message, "Which Friday and AM or PM?");
  assert.equal((await prepare(a, edit(taskA, { priority: "high" }, { questions: ["Please confirm the time."] }))).kind, "clarification");

  const requestId = randomUUID();
  const reviewA = await prepare(a, create({}, { by: "name", value: " product " }), requestId, "voice");
  assert.equal(reviewA.kind, "review"); assert.equal(reviewA.review.values.domainId, domainA);
  assert.equal(reviewA.review.reviewRequired, true); assert.equal(reviewA.review.executable, false);
  assert.ok(!JSON.stringify(reviewA).includes(domainB));
  assert.equal((await prepare(b, create({}, { by: "name", value: "Product" }), requestId)).review.values.domainId, domainB);
  const proposalCount = [...records.keys()].filter(k => k.startsWith("aiProposals-")).length;
  const duplicate = await prepare(a, create({}, { by: "name", value: " product " }), requestId, "voice");
  assert.equal(duplicate.review.proposalId, reviewA.review.proposalId);
  assert.equal([...records.keys()].filter(k => k.startsWith("aiProposals-")).length, proposalCount);
  await assert.rejects(() => prepare(a, create({ title: "Different" }), requestId, "voice"), /different proposal/);
  await assert.rejects(() => inspect(b, reviewA.review.proposalId), /unavailable/);
  assert.equal((await prepare(a, create({}, { by: "id", value: domainB }))).kind, "clarification");
  assert.equal((await prepare(a, edit(taskB, { title: "Steal" }))).kind, "clarification");
  assert.equal((await prepare(a, edit("invalid", { title: "Invalid" }))).kind, "clarification");
  const titleMatch = await prepare(a, { kind: "edit", target: { by: "title", value: base.title }, changes: { priority: "high" } });
  assert.equal(titleMatch.review.taskId, taskA);
  const duplicateTask = await db.insert("tasks", { ...base, ownerId: a, status: "open", workDate: "2026-12-04" });
  const ambiguous = await prepare(a, { kind: "edit", target: { by: "title", value: base.title }, changes: { priority: "high" } });
  assert.equal(ambiguous.kind, "clarification"); assert.equal(ambiguous.choices.length, 2);
  assert.ok(ambiguous.choices.every(c => c.id !== taskB));
  await db.delete(duplicateTask);
  const duplicateDomain = await db.insert("domains", { ownerId: a, name: "PRODUCT", color: "blue", icon: "layers" });
  assert.equal((await prepare(a, create({}, { by: "name", value: "Product" }))).choices.length, 2);
  await db.delete(duplicateDomain);
  assert.equal(frozenTasks(), taskBaseline, "preparation/inspection never changes task/domain/subtask/activity rows");

  const edited = await prepare(a, edit(taskA, { priority: "urgent" }));
  assert.equal(edited.review.values.description, base.description);
  assert.equal(edited.review.values.domainId, domainA);
  assert.deepEqual(edited.review.changedFields, ["priority"]);
  assert.deepEqual(edited.review.stepKeys, [stepA, stepA2]);
  assert.equal((await prepare(a, edit(taskA, {}))).kind, "clarification");
  assert.equal((await prepare(a, edit(taskA, {}, { subtaskChanges: [{ op: "remove", key: stepB }] }))).kind, "clarification");
  assert.equal((await prepare(a, edit(taskA, {}, { subtaskChanges: [{ op: "remove", key: stepA }, { op: "remove", key: stepA }] }))).kind, "clarification");
  const stepsChanged = await prepare(a, edit(taskA, {}, { subtaskChanges: [{ op: "update", key: stepA, title: "Revised step" }, { op: "add", title: "New step" }] }));
  assert.equal(stepsChanged.review.values.subtasks[1].title, "Another step");
  assert.deepEqual(stepsChanged.review.stepKeys.slice(0, 2), [stepA, stepA2]);
  assert.ok(stepsChanged.review.stepKeys[2].startsWith("new:"));
  assert.equal(records.get(stepA2).completedAt, now);
  const cleared = await prepare(a, edit(taskA, { description: null, estimatedMinutes: null }, { domain: { by: "uncategorized" } }));
  assert.equal(cleared.review.values.description, undefined); assert.equal(cleared.review.values.domainId, undefined);
  await db.patch(stepA, { title: "Changed after preparation" });
  assert.equal((await inspect(a, edited.review.proposalId)).kind, "clarification");
  await db.patch(stepA, { title: "Keep this step" });
  assert.equal((await inspect(a, edited.review.proposalId)).kind, "review");
  await db.patch(taskA, { priority: "low" });
  assert.equal((await inspect(a, edited.review.proposalId)).kind, "clarification");
  await db.patch(taskA, { priority: "medium" });
  await db.patch(domainA, { name: "Renamed" });
  assert.equal((await inspect(a, reviewA.review.proposalId)).kind, "clarification");
  await db.patch(domainA, { name: "Product" });

  await db.patch(taskA, { schedule: { type: "flexible", dueDate: "2026-12-01" } });
  assert.equal((await prepare(a, edit(taskA, { title: "Historical date retained" }))).kind, "review");
  assert.equal((await prepare(a, edit(taskA, { schedule: { type: "flexible", dueDate: "2026-12-02" } }))).kind, "clarification");
  await db.patch(taskA, { schedule: base.schedule });
  const recurrence = { frequency: "daily", interval: 1, unit: "day", end: { type: "never" } };
  await db.patch(taskA, { recurrence });
  assert.equal((await prepare(a, edit(taskA, { priority: "high" }))).issues[0].path, "editScope");
  assert.equal((await prepare(a, edit(taskA, { recurrence: null }, { editScope: "this" }))).kind, "clarification");
  assert.equal((await prepare(a, edit(taskA, { priority: "high" }, { editScope: "this" }))).kind, "review");
  const series = await db.insert("taskSeries", { ownerId: a, active: true, nextOrdinal: 2 });
  await db.patch(taskA, { seriesId: series });
  const future = await prepare(a, edit(taskA, { priority: "high" }, { editScope: "future" }));
  await db.patch(series, { nextOrdinal: 3 });
  assert.equal((await inspect(a, future.review.proposalId)).kind, "clarification");
  await db.patch(taskA, { recurrence: undefined, seriesId: undefined, status: "completed" });
  assert.equal((await prepare(a, edit(taskA, { schedule: { type: "flexible", dueDate: "2026-12-05" } }))).kind, "clarification");
  assert.equal((await prepare(a, edit(taskA, { timezone: "Asia/Kolkata" }))).kind, "clarification");

  now = PriorDate.parse("2026-12-03T23:58:00Z");
  const midnight = await prepare(a, create({ schedule: { type: "flexible", dueDate: "2026-12-03" } }));
  now += 3 * 60_000;
  assert.equal((await inspect(a, midnight.review.proposalId)).kind, "clarification", "fresh date validation runs even before TTL expires");
  now = reviewA.review.expiresAt;
  assert.equal((await inspect(a, reviewA.review.proposalId)).kind, "clarification");
  await handlers.removeExpired._handler(ctx(null), { id: reviewA.review.proposalId });
  assert.equal(records.has(reviewA.review.proposalId), false);
  assert.ok(jobs.length > 0);
  assert.equal(helpers.fingerprint({ b: 1, a: 2 }), helpers.fingerprint({ a: 2, b: 1 }));
  assert.notEqual(helpers.fingerprint({ title: "Before" }), helpers.fingerprint({ title: "After" }));
  assert.ok(!("confirm" in handlers) && !("apply" in handlers));
  console.log("PASS: AI proposal strict schemas, user-isolated task/domain matches, clarification, preservation, subtask IDs, retry conflicts, stale task/subtask/domain/series, fresh dates, expiry and proposal preparation never applies task changes.");
} finally {
  globalThis.Date = PriorDate; db.normalizeId = originalNormalize;
  if (originalEnv.key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalEnv.key;
  if (originalEnv.enabled === undefined) delete process.env.TEMPO_AI_ENABLED; else process.env.TEMPO_AI_ENABLED = originalEnv.enabled;
}
