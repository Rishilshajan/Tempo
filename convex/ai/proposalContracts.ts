/** TEMPO-009 Phase 2 — Stored/wire proposal shape is distinct from task data and approval. */
import { v } from "convex/values";
import { taskInputFields, subtaskInput } from "../taskFields";
export const proposalReview = v.object({
  proposalId: v.id("aiProposals"), kind: v.union(v.literal("create"), v.literal("edit")),
  values: v.object({ ...taskInputFields, subtasks: v.array(subtaskInput), requestId: v.string() }),
  originalValues: v.optional(v.object({ ...taskInputFields, subtasks: v.array(subtaskInput), requestId: v.string() })),
  originalDomainLabel: v.optional(v.string()),
  taskId: v.optional(v.id("tasks")), editScope: v.optional(v.union(v.literal("this"), v.literal("future"))),
  stepKeys: v.array(v.string()), expectedStepIds: v.array(v.string()),
  domainLabel: v.string(), changedFields: v.array(v.string()), expiresAt: v.number(),
  reviewRequired: v.literal(true), executable: v.literal(false),
});
export const proposalResult = v.union(
  v.object({ kind: v.literal("review"), review: proposalReview }),
  v.object({ kind: v.literal("clarification"), issues: v.array(v.object({ path: v.string(), message: v.string() })),
    choices: v.array(v.object({ type: v.union(v.literal("task"), v.literal("domain")), id: v.string(), label: v.string() })) }),
);
export const aiProposalFields = {
  ownerId: v.string(), requestId: v.string(), inputFingerprint: v.string(),
  kind: v.union(v.literal("create"), v.literal("edit")),
  values: v.object({ ...taskInputFields, subtasks: v.array(subtaskInput), requestId: v.string() }),
  taskId: v.optional(v.id("tasks")), baseline: v.string(), domainBaseline: v.string(),
  editScope: v.optional(v.union(v.literal("this"), v.literal("future"))),
  stepKeys: v.array(v.string()), expectedStepIds: v.array(v.string()),
  changedFields: v.array(v.string()), expiresAt: v.number(),
  appliedTaskId: v.optional(v.id("tasks")), appliedAt: v.optional(v.number()),
};
/** TEMPO-009 Phase 5 - Minimal durable replay receipt; reviewed content is never copied here. */
export const aiConfirmationFields = {
  ownerId: v.string(), proposalId: v.id("aiProposals"), requestId: v.string(),
  fingerprint: v.string(), kind: v.union(v.literal("create"), v.literal("edit")),
  taskId: v.id("tasks"), createdAt: v.number(), expiresAt: v.number(),
};
