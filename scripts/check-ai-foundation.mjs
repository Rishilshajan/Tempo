// TEMPO-009: real request/reservation handlers + real Rate Limiter math; provider is mocked, no live data.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { getFunctionName } from "convex/server";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
const { ConvexError } = createRequire(import.meta.url)("convex/values");

const RealDate = Date;
let now = RealDate.parse("2026-12-03T12:00:00Z");
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
};
const originalEnv = Object.fromEntries(["GEMINI_API_KEY", "TEMPO_AI_ENABLED", "TEMPO_AI_MODEL"].map(k => [k, process.env[k]]));
process.env.GEMINI_API_KEY = "synthetic-test-secret";
process.env.TEMPO_AI_ENABLED = "true";
process.env.TEMPO_AI_MODEL = "gemini-3.5-flash-lite";
globalThis.aiTestProvider = { calls: 0, error: null, response: { kind: "answer", message: "Foundation ready; no tasks were changed." } };
const compile = async (file, mock = false) => {
  const result = await build({ entryPoints: [file], bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    plugins: mock ? [{ name: "mock-provider-only", setup(b) {
      b.onResolve({ filter: /^\.\/provider$/ }, () => ({ path: "provider", namespace: "mock" }));
      b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: `
        export async function generateFoundationReply(){
          const state=globalThis.aiTestProvider;state.calls++;
          if(state.error)throw state.error;
          return {response:state.response,inputTokens:12,outputTokens:8};
        }`, loader: "js" }));
    } }] : [],
  });
  const loaded = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(createRequire(import.meta.url), loaded, loaded.exports);
  return loaded.exports;
};
const assistant = await compile("convex/ai/assistant.ts", true);
const status = await compile("convex/ai/status.ts");
const usage = await compile("convex/ai/usage.ts");
const validation = await compile("src/lib/validation/ai.ts");
const rate = await compile("node_modules/@convex-dev/rate-limiter/src/component/lib.ts");
const rows = new Map();
const scheduled = [];
let sequence = 0;
const db = {
  async get(id) { return rows.get(id) ?? null; },
  async insert(table, value) { const id = `${table}-${++sequence}`; rows.set(id, { _id: id, ...structuredClone(value) }); return id; },
  async patch(...args) { const [id, value] = args.length === 3 ? args.slice(1) : args; const next = { ...rows.get(id), ...value }; for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]; rows.set(id, next); },
  async delete(id) { rows.delete(id); },
  query(table) {
    const checks = [];
    const q = { eq(k, value) { checks.push(row => row[k] === value); return q; } };
    const matches = () => [...rows.values()].filter(row => row._id.startsWith(`${table}-`) && checks.every(check => check(row)));
    return { withIndex(name, fn) { fn(q); return this; }, async unique() { const found = matches(); assert.ok(found.length < 2); return found[0] ?? null; }, async first() { return matches()[0] ?? null; } };
  },
};
// The harness serializes top-level mutations and rolls back all nested component writes,
// matching the atomic boundary guaranteed by Convex, not testing OCC itself.
let queue = Promise.resolve();
function context(owner = "owner-a") {
  const ctx = { db, auth: { async getUserIdentity() { return owner ? { tokenIdentifier: owner, subject: owner } : null; } },
    scheduler: { async runAfter(ms, ref, args) { scheduled.push({ at: now + ms, name: getFunctionName(ref), args }); return `job-${scheduled.length}`; } } };
  const invoke = async (ref, args) => {
    if (args.config && args.name) return rate.rateLimit._handler({ db }, args);
    if (getFunctionName(ref) === "ai/proposals:recover") return globalThis.aiTestRecovery ?? { state: "missing" };
    const name = getFunctionName(ref).split(":")[1];
    return usage[name]._handler({ ...ctx, runMutation: invoke }, args);
  };
  ctx.runMutation = (ref, args) => {
    const execute = async () => {
      const before = structuredClone(rows), jobs = scheduled.length;
      try { return await invoke(ref, args); }
      catch (e) { rows.clear(); for (const row of before) rows.set(...row); scheduled.length = jobs; throw e; }
    };
    const running = queue.then(execute); queue = running.catch(() => {}); return running;
  };
  return ctx;
}
const input = () => ({ requestId: randomUUID(), text: "Check the foundation only.", source: "typed" });
const request = (ctx, args = input()) => assistant.request._handler(ctx, args);
const state = key => [...rows.values()].find(row => row.key === key);
// Exercise the real provider adapter's schema and call settings with a fake Agent.
const adapterBuild = await build({ entryPoints: ["convex/ai/provider.ts"], bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
  plugins: [{ name: "adapter-sdk-boundary", setup(b) {
    b.onResolve({ filter: /^(@convex-dev\/agent|@ai-sdk\/google)$/ }, args => ({ path: args.path, namespace: "sdk" }));
    b.onLoad({ filter: /.*/, namespace: "sdk" }, args => ({ loader: "js", contents: args.path === "@convex-dev/agent" ? `
      export class Agent { constructor(component,options){globalThis.aiAdapterOptions=options;}
        async generateObject(ctx,scope,args,options){globalThis.aiAdapterCall={scope,args,options};return {object:Array.isArray(globalThis.aiAdapterResponse)?globalThis.aiAdapterResponse.shift():globalThis.aiAdapterResponse,usage:{inputTokens:4,outputTokens:2}};}}
    ` : `export const createGoogleGenerativeAI=()=>model=>({model});` }));
  } }],
});
const adapter = { exports: {} };
new Function("require", "module", "exports", adapterBuild.outputFiles[0].text)(createRequire(import.meta.url), adapter, adapter.exports);
const realAdapter = await compile("convex/ai/provider.ts");
try {
  // Keep the complete Agent+Google SDK pipeline real; fake only the HTTP boundary.
  // This catches missing authenticated Agent scope, unlike a mocked Agent class.
  const originalFetch = globalThis.fetch;
  const originalWarnings = globalThis.AI_SDK_LOG_WARNINGS;
  try {
    globalThis.AI_SDK_LOG_WARNINGS = false;
    let httpCalls = 0;
    const responses = [
      { intent: "read", message: "", query: { mode: "none", title: null, date: null } },
      { kind: "answer", message: "Connection ready.", referencedTaskIds: [], proposalJson: null },
    ];
    globalThis.fetch = async (url, init) => {
      httpCalls++;
      assert.ok(String(url).startsWith("https://generativelanguage.googleapis.com/"));
      assert.ok(!init.body.includes("owner-a"), "internal ownership is not included in model prompts");
      return new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(responses.shift()) }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 8, totalTokenCount: 13 } }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const reply = await realAdapter.generateFoundationReply({ ...context(), runQuery: async () => ({ domains: [], tasks: [], truncated: false, descriptionTruncated: false }) }, "fake-key-only", "gemini-3.5-flash-lite", "Synthetic test.");
    assert.equal(reply.response.message, "Connection ready.");
    assert.equal(reply.inputTokens, 10); assert.equal(reply.outputTokens, 16);
    assert.equal(httpCalls, 2);
  } finally { globalThis.fetch = originalFetch; globalThis.AI_SDK_LOG_WARNINGS = originalWarnings; }
  globalThis.aiAdapterResponse = { intent: "clarification", message: "Which task?", query: { mode: "none", title: null, date: null } };
  assert.equal((await adapter.exports.generateFoundationReply(context(), "fake", "gemini-3.5-flash-lite", "synthetic")).response.kind, "clarification");
  assert.equal(globalThis.aiAdapterCall.args.maxRetries, 0);
  assert.equal(globalThis.aiAdapterCall.args.maxOutputTokens, 512);
  assert.ok(globalThis.aiAdapterCall.args.abortSignal instanceof AbortSignal);
  assert.equal(globalThis.aiAdapterCall.options.storageOptions.saveMessages, "none");
  assert.equal(globalThis.aiAdapterOptions.tools, undefined);
  assert.deepEqual(globalThis.aiAdapterCall.scope, { userId: "owner-a" });
  assert.equal(globalThis.aiAdapterCall.options.contextOptions.recentMessages, 0);
  assert.equal(globalThis.aiAdapterCall.options.contextOptions.searchOtherThreads, false);
  globalThis.aiAdapterResponse = { kind: "create", message: "Saved task" };
  await assert.rejects(() => adapter.exports.generateFoundationReply(context(), "fake", "gemini-3.5-flash-lite", "synthetic"));
  await assert.rejects(() => adapter.exports.generateFoundationReply(context(null), "fake", "gemini-3.5-flash-lite", "synthetic"), /Sign in/);
  assert.equal(validation.parseAiRequest({ ...input(), text: "  hello  ", source: "voice" }).text, "hello");
  for (const value of [{ ...input(), text: " " }, { ...input(), text: "x".repeat(8001) }, { ...input(), requestId: "bad" }, { ...input(), ownerId: "other" }]) assert.throws(() => validation.parseAiRequest(value));
  assert.throws(() => validation.aiResponseSchema.parse({ kind: "create", message: "Saved" }));
  await assert.rejects(() => request(context(null)), /Sign in/);
  await assert.rejects(() => status.availability._handler(context(null), {}), /Sign in/);
  assert.equal((await request(context(), { ...input(), text: " " })).code, "INVALID_INPUT");
  assert.equal(rows.size, 0);
  process.env.TEMPO_AI_ENABLED = "false";
  assert.equal((await request(context())).code, "DISABLED");
  process.env.TEMPO_AI_ENABLED = "true"; delete process.env.GEMINI_API_KEY;
  assert.equal((await request(context())).code, "NOT_CONFIGURED");
  process.env.GEMINI_API_KEY = "synthetic-test-secret";
  process.env.TEMPO_AI_MODEL = "paid-unapproved-model";
  assert.equal((await request(context())).code, "NOT_CONFIGURED");
  process.env.TEMPO_AI_MODEL = "gemini-3.5-flash-lite";
  assert.equal(globalThis.aiTestProvider.calls, 0);
  const availability = await status.availability._handler(context(), {});
  assert.equal(availability.taskToolsEnabled, false); assert.equal(availability.reviewRequired, true);
  assert.equal(availability.subject, "owner-a", "client can match backend authentication to its current account");
  assert.ok(!JSON.stringify(availability).includes("synthetic-test-secret"));

  const first = input();
  assert.equal((await request(context(), first)).ok, true);
  assert.equal((await request(context(), first)).code, "DUPLICATE");
  globalThis.aiTestRecovery = { state: "ready", response: { kind: "answer", message: "Recovered draft." } };
  assert.equal((await request(context(), first)).response.message, "Recovered draft.");
  globalThis.aiTestRecovery = { state: "pending" };
  assert.equal((await request(context(), first)).code, "BUSY");
  delete globalThis.aiTestRecovery;
  assert.equal(globalThis.aiTestProvider.calls, 1);
  assert.equal((await request(context("owner-b"))).code, "RATE_LIMITED");
  assert.equal(state("project").count, 2);
  assert.equal(state("user:owner-a").activeRequest, undefined);
  const serialized = JSON.stringify([...rows.values()]);
  assert.ok(!serialized.includes(first.text)); assert.ok(!serialized.includes("Foundation ready"));
  assert.ok(!serialized.includes("synthetic-test-secret"));

  now += 12_000;
  const reserveRef = (await import("convex/server")).makeFunctionReference("ai/usage:reserve");
  const pending = await context().runMutation(reserveRef, { requestId: randomUUID() });
  now += 12_000;
  const before = state("project").count;
  assert.equal((await request(context())).code, "BUSY");
  assert.equal(state("project").count, before);
  await assert.rejects(() => usage.finish._handler(context("owner-b"), { id: pending, status: "succeeded" }), /FORBIDDEN/);
  now += 46_000;
  await usage.expire._handler(context(null), { id: pending });
  assert.equal(rows.get(pending).status, "failed");
  assert.equal(state("user:owner-a").activeRequest, undefined);

  globalThis.aiTestProvider.error = Object.assign(new Error("synthetic-test-secret provider URL"), { statusCode: 429 });
  const failed = await request(context());
  assert.equal(failed.code, "RATE_LIMITED"); assert.ok(!JSON.stringify(failed).includes("synthetic-test-secret"));
  assert.equal(state("user:owner-a").activeRequest, undefined);
  globalThis.aiTestProvider.error = null;
  now += 60_000;
  // A later limiter rejection must roll back earlier component deductions.
  const projectLimiter = [...rows.values()].find(r => r.name === "projectRequests");
  const tokenLimiter = [...rows.values()].find(r => r.name === "projectTokens");
  tokenLimiter.value = 0; tokenLimiter.ts = now;
  const limiterBefore = structuredClone(projectLimiter);
  assert.equal((await request(context())).code, "RATE_LIMITED");
  assert.deepEqual(rows.get(limiterBefore._id), limiterBefore);
  now += 60_000;
  state("project").count = 399;
  assert.equal((await request(context())).code, "RATE_LIMITED");
  state("project").count = 4; state("user:owner-a").count = 100;
  assert.equal((await request(context())).code, "RATE_LIMITED");
  assert.equal(usage.quotaDay(RealDate.parse("2026-12-04T07:59:59Z")), "2026-12-03");
  assert.equal(usage.quotaDay(RealDate.parse("2026-12-04T08:00:00Z")), "2026-12-04");
  assert.equal(usage.quotaDay(RealDate.parse("2026-07-04T07:00:00Z")), "2026-07-04");
  now = RealDate.parse("2026-12-04T08:00:00Z");
  const parallel = await Promise.all([request(context()), request(context())]);
  assert.equal(parallel.filter(r => r.ok).length, 1);
  assert.equal(state("project").count, 2);
  for (const code of ["TIMEOUT", "INVALID_RESPONSE", "DISABLED", "NOT_CONFIGURED"]) assert.equal(assistant.safeFailure(new ConvexError({ code })).code, code);
  assert.equal(assistant.safeFailure(Object.assign(new Error(), { name: "TimeoutError" })).code, "TIMEOUT");
  assert.equal(assistant.safeFailure(Object.assign(new Error(), { name: "AI_NoObjectGeneratedError" })).code, "INVALID_RESPONSE");
  const expiresAt = rows.get(pending).expiresAt;
  await usage.removeExpired._handler(context(null), { id: pending }); assert.ok(rows.has(pending));
  now = expiresAt; await usage.removeExpired._handler(context(null), { id: pending }); assert.ok(!rows.has(pending));
  assert.ok([...rows.keys()].every(k => /^(aiRequests|aiUsageState|rateLimits)-/.test(k)), "no task/domain tables are touched");
  console.log("PASS: AI auth, strict contracts, no-write foundation, real limiter budgets/rollback, daily reset, duplicate/concurrent guards, leases, secret-safe errors and metadata expiry.");
} finally {
  globalThis.Date = RealDate; delete globalThis.aiTestProvider;
  delete globalThis.aiTestRecovery;
  delete globalThis.aiAdapterResponse; delete globalThis.aiAdapterOptions; delete globalThis.aiAdapterCall;
  for (const [k, v] of Object.entries(originalEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
}
