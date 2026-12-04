/** TEMPO-009 - Short-lived owner-bound proposals; Phase 5 confirmation separately reuses this fresh review boundary. */
import { ConvexError, v, type Infer } from "convex/values";
import { z } from "zod";
import { RateLimiter, MINUTE, DAY } from "@convex-dev/rate-limiter";
import { mutation, internalMutation, type MutationCtx } from "../_generated/server";
import { components, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { parseAiProposal } from "../../src/lib/validation/ai-proposal";
import { createTaskSchema, editTaskSchema } from "../../src/lib/validation/task";
import { clarify, fingerprint, proposalOwner, PROPOSAL_TTL_MS, resolveDomain, taskSnapshot } from "./proposalHelpers";
import { proposalResult, proposalReview } from "./proposalContracts";
import { taskFormValues, validateProposal, validationIssues } from "./proposalValidation";
import { aiConfig } from "./config";
import { responseValue } from "./contracts";

const limits = new RateLimiter(components.rateLimiter, {
  proposalPrepares: { kind: "token bucket", rate: 10, capacity: 2, period: MINUTE },
  proposalDaily: { kind: "fixed window", rate: 100, period: DAY },
});

/** TEMPO-009-F29 — Both endpoints recheck ownership, expiry, task/subtask/series snapshots, domain and fresh date rules. */
export async function reviewProposal(ctx: MutationCtx, ownerId: string, row: Doc<"aiProposals">, override?: {
  values: Infer<typeof proposalReview>["values"]; stepKeys: string[];
}): Promise<Infer<typeof proposalResult>> {
  if (row.ownerId !== ownerId) throw new ConvexError("This proposal is unavailable.");
  if (row.appliedTaskId) return clarify("proposal", "This draft was already saved. Open the saved task instead.");
  if (row.expiresAt <= Date.now()) return clarify("proposal", "This proposal expired. Prepare it again before reviewing.");
  const domain = await resolveDomain(ctx, ownerId, row.values.domainId ? { by: "id", value: row.values.domainId } : undefined);
  if (domain && "kind" in domain) return domain;
  if (fingerprint(domain) !== row.domainBaseline) return clarify("domain", "The domain changed. Prepare a new proposal.");
  let original;
  let originalDomainLabel: string | undefined;
  if (row.kind === "edit") {
    const task = row.taskId ? await ctx.db.get(row.taskId) : null;
    if (!task || task.ownerId !== ownerId || task.recurrenceCancelled) return clarify("target", "Choose an available task.");
    const snapshot = await taskSnapshot(ctx, task, row.editScope ?? "this");
    if (snapshot.baseline !== row.baseline) return clarify("changes", "The task, subtasks or repeat series changed. Prepare a new proposal to preserve those edits.");
    original = { ...taskFormValues(task, snapshot.steps, row.requestId), domainId: task.domainId };
    const priorDomain = task.domainId ? await ctx.db.get(task.domainId) : null;
    originalDomainLabel = priorDomain?.ownerId === ownerId ? priorDomain.name : "Uncategorized";
  }
  const values = override?.values ?? row.values;
  const stepKeys = override?.stepKeys ?? row.stepKeys;
  const selectedDomain = override ? await resolveDomain(ctx, ownerId, values.domainId ? { by: "id", value: values.domainId } : { by: "uncategorized" }) : domain;
  if (selectedDomain && "kind" in selectedDomain) return selectedDomain;
  const schema = original ? editTaskSchema(original, stepKeys, row.expectedStepIds, row.editScope !== "future" && !!original.recurrence) : createTaskSchema;
  const checked = schema.strict().safeParse(values);
  if (!checked.success) return validationIssues(checked.error.issues);
  return { kind: "review", review: {
    proposalId: row._id, kind: row.kind, values: { ...checked.data, domainId: values.domainId },
    ...(original ? { originalValues: original, originalDomainLabel } : {}),
    ...(row.taskId ? { taskId: row.taskId } : {}), ...(row.editScope ? { editScope: row.editScope } : {}),
    stepKeys, expectedStepIds: row.expectedStepIds,
    domainLabel: selectedDomain?.name ?? "Uncategorized", changedFields: row.changedFields, expiresAt: row.expiresAt,
    reviewRequired: true, executable: false,
  } };
}

/** TEMPO-009-F30 — Future UI/extraction passes untrusted JSON here; valid proposals persist separately from tasks. */
export const prepare = mutation({
  args: { requestId: v.string(), payload: v.string(), source: v.union(v.literal("typed"), v.literal("pasted"), v.literal("voice")) },
  returns: proposalResult,
  handler: async (ctx, args): Promise<Infer<typeof proposalResult>> => {
    const ownerId = await proposalOwner(ctx);
    if (!aiConfig().enabled) throw new ConvexError("AI proposals are unavailable. Your regular task forms still work.");
    if (!z.uuid().safeParse(args.requestId).success) return clarify("requestId", "Use a valid request ID.");
    let parsed;
    try { parsed = parseAiProposal(args.payload); }
    catch { return clarify("proposal", "Provide a valid proposal within 32,000 characters."); }
    if (!parsed.success) return validationIssues(parsed.error.issues);
    const inputFingerprint = fingerprint({ proposal: parsed.data, source: args.source });
    const prior = await ctx.db.query("aiProposals").withIndex("by_ownerId_and_requestId", q => q.eq("ownerId", ownerId).eq("requestId", args.requestId)).unique();
    if (prior) {
      if (prior.inputFingerprint !== inputFingerprint) throw new ConvexError("This request ID already belongs to a different proposal.");
      return reviewProposal(ctx, ownerId, prior);
    }
    for (const name of ["proposalPrepares", "proposalDaily"] as const) {
      const status = await limits.limit(ctx, name, { key: ownerId });
      if (!status.ok) throw new ConvexError("Too many proposal requests. Try again later.");
    }
    const ready = await validateProposal(ctx, ownerId, parsed.data, args.requestId);
    if (ready.kind === "clarification") return ready;
    const { domainLabel: _, ...stored } = ready;
    const { domainId, ...formValues } = stored.values;
    const values = { ...formValues, ...(domainId ? { domainId: ctx.db.normalizeId("domains", domainId)! } : {}) };
    const id = await ctx.db.insert("aiProposals", { ...stored, values, ownerId, requestId: args.requestId, inputFingerprint, expiresAt: Date.now() + PROPOSAL_TTL_MS });
    await ctx.scheduler.runAfter(PROPOSAL_TTL_MS, internal.ai.proposals.removeExpired, { id });
    const row = await ctx.db.get(id);
    if (!row) throw new ConvexError("This proposal is unavailable.");
    return reviewProposal(ctx, ownerId, row);
  },
});

/** TEMPO-009-F31 — Opening/revisiting review revalidates; this never approves or applies a proposal. */
export const inspect = mutation({
  args: { id: v.id("aiProposals") }, returns: proposalResult,
  handler: async (ctx, { id }) => {
    const ownerId = await proposalOwner(ctx);
    const row = await ctx.db.get(id);
    if (!row || row.ownerId !== ownerId) throw new ConvexError("This proposal is unavailable.");
    return reviewProposal(ctx, ownerId, row);
  },
});

/** TEMPO-009-F85 - Explicit retry recovers an owned prepared draft after transport loss; never regenerates or applies it. */
export const recover = mutation({
  args: { requestId: v.string() },
  returns: v.union(v.object({ state: v.literal("ready"), response: responseValue }),
    v.object({ state: v.literal("pending") }), v.object({ state: v.literal("missing") })),
  handler: async (ctx, { requestId }) => {
    const ownerId = await proposalOwner(ctx);
    if (!z.uuid().safeParse(requestId).success) throw new ConvexError("Use a valid request ID.");
    const row = await ctx.db.query("aiProposals").withIndex("by_ownerId_and_requestId", q => q.eq("ownerId", ownerId).eq("requestId", requestId)).unique();
    if (row) {
      const proposal = await reviewProposal(ctx, ownerId, row);
      return { state: "ready" as const, response: {
        kind: proposal.kind === "review" ? "answer" as const : "clarification" as const,
        message: proposal.kind === "review" ? "Recovered your draft. Nothing has been saved." : proposal.issues.map(issue => issue.message).join("\n").slice(0, 2000),
        proposal,
      } };
    }
    const request = await ctx.db.query("aiRequests").withIndex("by_ownerId_and_requestId", q => q.eq("ownerId", ownerId).eq("requestId", requestId)).unique();
    return { state: request?.status === "pending" ? "pending" as const : "missing" as const };
  },
});

/** TEMPO-009-F32 — Preparation schedules short retention; no unbounded proposal scan or background AI call. */
export const removeExpired = internalMutation({
  args: { id: v.id("aiProposals") }, returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (row && row.expiresAt <= Date.now()) await ctx.db.delete(id);
    return null;
  },
});
