/** TEMPO-009 Phase 5 - Explicit reviewed save boundary; never exposed as a model tool. */
import { ConvexError, v, type Infer } from "convex/values";
import { z } from "zod";
import { mutation, query, internalMutation } from "../_generated/server";
import { api, internal } from "../_generated/api";
import { taskInputFields, subtaskInput } from "../taskFields";
import { fingerprint, proposalOwner } from "./proposalHelpers";
import { reviewProposal } from "./proposals";
const RECEIPT_TTL_MS = 7 * 24 * 60 * 60_000;
const confirmationResult = v.object({ taskId: v.id("tasks"), kind: v.union(v.literal("create"), v.literal("edit")), replayed: v.boolean() });

/** TEMPO-009-F75 - Stable server-namespaced execution UUID prevents client form/request IDs aliasing manual creates. */
function executionId(ownerId: string, proposalId: string) {
  const hex = fingerprint({ namespace: "tempo-ai-confirm-v1", ownerId, proposalId });
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** TEMPO-009-F76 - User clicks Create task/Apply changes; snapshot checks, task write and replay receipt share one transaction. */
export const confirm = mutation({
  args: {
    proposalId: v.id("aiProposals"), requestId: v.string(), confirmed: v.literal(true),
    values: v.object({ ...taskInputFields, subtasks: v.array(subtaskInput), requestId: v.string() }),
    stepKeys: v.array(v.string()), editScope: v.optional(v.union(v.literal("this"), v.literal("future"))),
  }, returns: confirmationResult,
  handler: async (ctx, args): Promise<Infer<typeof confirmationResult>> => {
    const ownerId = await proposalOwner(ctx);
    if (args.confirmed !== true || !z.uuid().safeParse(args.requestId).success || !z.uuid().safeParse(args.values.requestId).success)
      throw new ConvexError("Review this draft and explicitly confirm the save.");
    if (args.stepKeys.length > 30 || args.stepKeys.some(key => !key || key.length > 200) || new Set(args.stepKeys).size !== args.stepKeys.length)
      throw new ConvexError("Reopen the review to check subtask identities.");
    const { requestId: _, ...reviewedValues } = args.values;
    const submitted = fingerprint({ proposalId: args.proposalId, values: reviewedValues, stepKeys: args.stepKeys, editScope: args.editScope });
    const priorRequest = await ctx.db.query("aiConfirmations").withIndex("by_ownerId_and_requestId", q => q.eq("ownerId", ownerId).eq("requestId", args.requestId)).unique();
    const priorProposal = await ctx.db.query("aiConfirmations").withIndex("by_ownerId_and_proposalId", q => q.eq("ownerId", ownerId).eq("proposalId", args.proposalId)).unique();
    const prior = priorRequest ?? priorProposal;
    if (prior) {
      if (prior.proposalId !== args.proposalId || prior.fingerprint !== submitted) throw new ConvexError("This draft was already confirmed with different details. Open the saved task instead.");
      return { taskId: prior.taskId, kind: prior.kind, replayed: true };
    }
    const row = await ctx.db.get(args.proposalId);
    if (!row || row.ownerId !== ownerId) throw new ConvexError("This proposal is unavailable.");
    if (args.editScope !== row.editScope) throw new ConvexError("The repeat edit scope changed. Prepare and review a new proposal.");
    if (row.kind === "edit" && args.stepKeys.length !== args.values.subtasks.length) throw new ConvexError("Reopen the review to check the subtasks.");
    const reviewed = await reviewProposal(ctx, ownerId, row, { values: { ...args.values, requestId: row.requestId }, stepKeys: args.stepKeys });
    if (reviewed.kind !== "review") throw new ConvexError(reviewed.issues.map(issue => issue.message).join(" "));
    const id = executionId(ownerId, row._id);
    const values = { ...reviewed.review.values, requestId: id };
    let taskId;
    if (row.kind === "create") {
      const collision = await ctx.db.query("tasks").withIndex("by_ownerId_and_requestId", q => q.eq("ownerId", ownerId).eq("requestId", id)).unique();
      if (collision) throw new ConvexError("This draft's save identifier is already in use. Prepare a new draft.");
      taskId = await ctx.runMutation(api.tasks.create, values);
    } else {
      if (!row.taskId) throw new ConvexError("This task is unavailable.");
      await ctx.runMutation(api.taskDetails.updateTask, { ...values, id: row.taskId, stepKeys: args.stepKeys, expectedStepIds: row.expectedStepIds, ...(row.editScope ? { editScope: row.editScope } : {}) });
      taskId = row.taskId;
    }
    const expiresAt = Date.now() + RECEIPT_TTL_MS;
    const receipt = await ctx.db.insert("aiConfirmations", { ownerId, proposalId: row._id, requestId: args.requestId, fingerprint: submitted, kind: row.kind, taskId, createdAt: Date.now(), expiresAt });
    await ctx.db.patch(row._id, { appliedTaskId: taskId, appliedAt: Date.now() });
    await ctx.scheduler.runAfter(RECEIPT_TTL_MS, internal.ai.confirmations.removeExpired, { id: receipt });
    return { taskId, kind: row.kind, replayed: false };
  },
});

/** TEMPO-009-F77 - Explicit review reopen checks an owner-only receipt before expired proposal inspection; never applies a draft. */
export const status = query({
  args: { proposalId: v.id("aiProposals") },
  returns: v.union(v.null(), v.object({ taskId: v.id("tasks"), kind: v.union(v.literal("create"), v.literal("edit")) })),
  handler: async (ctx, { proposalId }) => {
    const ownerId = await proposalOwner(ctx);
    const receipt = await ctx.db.query("aiConfirmations").withIndex("by_ownerId_and_proposalId", q => q.eq("ownerId", ownerId).eq("proposalId", proposalId)).unique();
    return receipt ? { taskId: receipt.taskId, kind: receipt.kind } : null;
  },
});

/** TEMPO-009-F78 - Confirmation schedules bounded receipt cleanup; expired proposals cannot become executable again. */
export const removeExpired = internalMutation({
  args: { id: v.id("aiConfirmations") }, returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (row && row.expiresAt <= Date.now()) await ctx.db.delete(id);
    return null;
  },
});
