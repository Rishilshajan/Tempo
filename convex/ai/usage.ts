/** TEMPO-009 — Atomic shared budgets, per-user leases and content-free request metadata. */
import { ConvexError, v } from "convex/values";
import { RateLimiter, MINUTE } from "@convex-dev/rate-limiter";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { components, internal } from "../_generated/api";
import { AI_LEASE_MS, AI_RETENTION_MS, aiConfig } from "./config";
import { errorCode } from "./contracts";

/** TEMPO-009-F15 — Each reservation reads current per-deployment caps; development can reserve less shared quota. */
function createLimiter(config: ReturnType<typeof aiConfig>) {
  return new RateLimiter(components.rateLimiter, {
  // One roundtrip reserves two provider starts; no unused-slot refund or retry burst.
  projectRequests: { kind: "token bucket", rate: config.requestsPerMinute, period: MINUTE, capacity: 2 },
  userRequests: { kind: "token bucket", rate: 5, period: MINUTE, capacity: 1 },
  // Reserve a conservative worst-case token budget, never credit failed calls.
  projectTokens: { kind: "token bucket", rate: config.tokensPerMinute, period: MINUTE, capacity: Math.max(40_000, config.tokensPerMinute) },
});
}

/** TEMPO-009-F04 — Authenticated internal writes derive owner from the session, never caller input. */
async function requireOwner(ctx: MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Sign in to use Tempo AI." });
  return identity.tokenIdentifier;
}

/** TEMPO-009-F05 — Reservation uses provider-local day to match Google's daily quota reset, including DST. */
export function quotaDay(now: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** TEMPO-009-F06 — assistant.request reserves all limits and a lease in one transaction before external work. */
export const reserve = internalMutation({
  args: { requestId: v.string() }, returns: v.id("aiRequests"),
  handler: async (ctx, { requestId }) => {
    const ownerId = await requireOwner(ctx);
    const config = aiConfig();
    if (!config.enabled) throw new ConvexError({ code: config.reason === "disabled" ? "DISABLED" : "NOT_CONFIGURED" });
    const prior = await ctx.db.query("aiRequests").withIndex("by_ownerId_and_requestId", q => q.eq("ownerId", ownerId).eq("requestId", requestId)).unique();
    if (prior) throw new ConvexError({ code: "DUPLICATE" });
    const now = Date.now();
    const day = quotaDay(now);
    const globalState = await ctx.db.query("aiUsageState").withIndex("by_key", q => q.eq("key", "project")).unique();
    const userState = await ctx.db.query("aiUsageState").withIndex("by_key", q => q.eq("key", `user:${ownerId}`)).unique();
    if (userState?.activeUntil && userState.activeUntil > now) throw new ConvexError({ code: "BUSY", retryAfterMs: userState.activeUntil - now });
    const projectCount = globalState?.day === day ? globalState.count : 0;
    const userCount = userState?.day === day ? userState.count : 0;
    if (projectCount + 2 > config.requestsPerDay || userCount >= 100) throw new ConvexError({ code: "RATE_LIMITED" });
    const limiter = createLimiter(config);
    for (const [name, options] of [
      ["projectRequests", { count: 2 }], ["userRequests", { key: ownerId }],
      ["projectTokens", { count: 40_000 }],
    ] as const) {
      const status = await limiter.limit(ctx, name, options);
      // Throwing rolls back all earlier limiter deductions in this mutation.
      if (!status.ok) throw new ConvexError({ code: "RATE_LIMITED", retryAfterMs: status.retryAfter });
    }
    const id = await ctx.db.insert("aiRequests", { ownerId, requestId, model: config.model, status: "pending", expiresAt: now + AI_RETENTION_MS });
    const project = { day, count: projectCount + 2 };
    if (globalState) await ctx.db.patch(globalState._id, project);
    else await ctx.db.insert("aiUsageState", { key: "project", ...project });
    const user = { day, count: userCount + 1, activeRequest: id, activeUntil: now + AI_LEASE_MS };
    if (userState) await ctx.db.patch(userState._id, user);
    else await ctx.db.insert("aiUsageState", { key: `user:${ownerId}`, ...user });
    await ctx.scheduler.runAfter(AI_LEASE_MS, internal.ai.usage.expire, { id });
    await ctx.scheduler.runAfter(AI_RETENTION_MS, internal.ai.usage.removeExpired, { id });
    return id;
  },
});

/** TEMPO-009-F07 — Completion stores only counts/status and releases only the matching active lease. */
export const finish = internalMutation({
  args: { id: v.id("aiRequests"), status: v.union(v.literal("succeeded"), v.literal("failed")),
    inputTokens: v.optional(v.number()), outputTokens: v.optional(v.number()), errorCode: v.optional(errorCode) },
  returns: v.null(),
  handler: async (ctx, { id, ...result }) => {
    const ownerId = await requireOwner(ctx);
    const row = await ctx.db.get(id);
    if (!row || row.ownerId !== ownerId) throw new ConvexError({ code: "FORBIDDEN" });
    if (row.status !== "pending") return null;
    await ctx.db.patch(id, result);
    await releaseLease(ctx, ownerId, id);
    return null;
  },
});

/** TEMPO-009-F08 — Completion and crash expiry cannot release a newer request's lease. */
async function releaseLease(ctx: MutationCtx, ownerId: string, id: string) {
  const state = await ctx.db.query("aiUsageState").withIndex("by_key", q => q.eq("key", `user:${ownerId}`)).unique();
  if (state?.activeRequest === id) await ctx.db.patch(state._id, { activeRequest: undefined, activeUntil: undefined });
}

/** TEMPO-009-F09 — Scheduled crash recovery marks abandoned work without invoking Gemini again. */
export const expire = internalMutation({
  args: { id: v.id("aiRequests") }, returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (row?.status === "pending") {
      await ctx.db.patch(id, { status: "failed", errorCode: "TIMEOUT" });
      await releaseLease(ctx, row.ownerId, id);
    }
    return null;
  },
});

/** TEMPO-009-F10 — Reservation schedules metadata expiry; no scan/cron is needed. */
export const removeExpired = internalMutation({
  args: { id: v.id("aiRequests") }, returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (row && row.expiresAt <= Date.now()) await ctx.db.delete(id);
    return null;
  },
});
