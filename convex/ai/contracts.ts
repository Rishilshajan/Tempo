/** TEMPO-009 — Convex wire validators complement the shared semantic Zod schemas. */
import { v } from "convex/values";
import { proposalResult } from "./proposalContracts";
export const responseValue = v.object({
  kind: v.union(v.literal("answer"), v.literal("clarification")), message: v.string(),
  proposal: v.optional(proposalResult),
  references: v.optional(v.array(v.object({ taskId: v.id("tasks"), title: v.string() }))),
});
export const errorCode = v.union(
  v.literal("DISABLED"), v.literal("NOT_CONFIGURED"), v.literal("INVALID_INPUT"),
  v.literal("RATE_LIMITED"), v.literal("BUSY"), v.literal("DUPLICATE"),
  v.literal("TIMEOUT"), v.literal("PROVIDER_UNAVAILABLE"), v.literal("INVALID_RESPONSE"),
);
export const resultValue = v.union(
  v.object({ ok: v.literal(true), requestId: v.string(), response: responseValue }),
  v.object({ ok: v.literal(false), code: errorCode, message: v.string(), retryAfterMs: v.optional(v.number()) }),
);
