/** TEMPO-009 Phase 2 — Untrusted proposal contract; never authorizes task writes. Code map: code-map.md. */
import { z } from "zod";
import { createTaskSchema, taskScheduleSchema, calendarDateSchema } from "./task";
import { recurrenceSchema } from "./recurrence";

export const AI_PROPOSAL_LIMIT = 32_000;
const fields = createTaskSchema.shape;
const strictSchedule = z.discriminatedUnion("type", [taskScheduleSchema.options[0].strict(), taskScheduleSchema.options[1].strict()]);
const strictRecurrence = recurrenceSchema.safeExtend({ end: z.discriminatedUnion("type", [
  recurrenceSchema.shape.end.options[0].strict(), recurrenceSchema.shape.end.options[1].strict(), recurrenceSchema.shape.end.options[2].strict(),
]) }).strict();
const draftFields = {
  title: fields.title.optional(), description: fields.description.nullable(),
  priority: fields.priority.optional(), schedule: strictSchedule.optional(), timezone: fields.timezone.optional(),
  estimatedMinutes: fields.estimatedMinutes.nullable(), recurrence: strictRecurrence.nullable().optional(),
  multiDay: fields.multiDay, allowOverlap: fields.allowOverlap,
};
const domain = z.discriminatedUnion("by", [
  z.object({ by: z.literal("id"), value: z.string().min(1).max(200) }).strict(),
  z.object({ by: z.literal("name"), value: z.string().trim().min(1).max(100) }).strict(),
  z.object({ by: z.literal("uncategorized") }).strict(),
]);
const target = z.discriminatedUnion("by", [
  z.object({ by: z.literal("id"), value: z.string().min(1).max(200) }).strict(),
  z.object({ by: z.literal("title"), value: fields.title }).strict(),
]);
const step = fields.subtasks.element.strict();
const subtaskChange = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add"), ...step.shape }).strict(),
  z.object({ op: z.literal("update"), key: z.string().min(1).max(200), title: fields.title.optional(), dueDate: calendarDateSchema.nullable().optional() }).strict()
    .refine(value => value.title !== undefined || value.dueDate !== undefined, "Choose a subtask field to change."),
  z.object({ op: z.literal("remove"), key: z.string().min(1).max(200) }).strict(),
]);
const common = { questions: z.array(z.string().trim().min(1).max(300)).max(10).default([]) };
export const aiProposalSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), ...common, domain: domain.optional(),
    values: z.object({ ...draftFields, subtasks: z.array(step).max(30).optional() }).strict() }).strict(),
  z.object({ kind: z.literal("edit"), ...common, target, domain: domain.optional(),
    editScope: z.enum(["this", "future"]).optional(), changes: z.object(draftFields).strict(),
    subtaskChanges: z.array(subtaskChange).min(1).max(30).optional() }).strict(),
  z.object({ kind: z.literal("clarification"), questions: z.array(z.string().trim().min(1).max(300)).min(1).max(10) }).strict(),
]);
export type AiProposal = z.infer<typeof aiProposalSchema>;
export type EditProposal = Extract<AiProposal, { kind: "edit" }>;

/** TEMPO-009-F16 — prepare checks bounded JSON and strict keys before any database lookup. */
export function parseAiProposal(json: string) {
  if (json.length > AI_PROPOSAL_LIMIT) throw new Error("Proposal too large.");
  return aiProposalSchema.safeParse(JSON.parse(json));
}
