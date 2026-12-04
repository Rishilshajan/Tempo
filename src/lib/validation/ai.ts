/** TEMPO-009 — Shared input/output contract. Phase 1 has no task-writing tools. Code map: code-map.md. */
import { z } from "zod";
import type { Infer } from "convex/values";
import type { proposalResult } from "../../../convex/ai/proposalContracts";
import type { Id } from "../../../convex/_generated/dataModel";

export const AI_INPUT_LIMIT = 8000;
export const AI_OUTPUT_LIMIT = 2000;
export const aiRequestSchema = z.object({
  requestId: z.uuid(),
  text: z.string().max(AI_INPUT_LIMIT, "Use 8,000 characters or fewer.").trim().min(1, "Enter an instruction."),
  source: z.enum(["typed", "pasted", "voice"]),
  timezone: z.string().max(100).refine(value => { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }, "Choose a valid timezone.").optional(),
}).strict();

// Proposal variants are deliberately deferred until review and task validation exist.
export const aiResponseSchema = z.object({
  kind: z.enum(["answer", "clarification"]),
  message: z.string().trim().min(1).max(AI_OUTPUT_LIMIT),
}).strict();
export type AiRequest = z.infer<typeof aiRequestSchema>;
export type AiResponse = z.infer<typeof aiResponseSchema> & {
  proposal?: Infer<typeof proposalResult>;
  references?: { taskId: Id<"tasks">; title: string }[];
};

/** TEMPO-009-F01 — Request entry calls this before authentication quotas/provider work. */
export function parseAiRequest(value: unknown): AiRequest {
  return aiRequestSchema.parse(value);
}
