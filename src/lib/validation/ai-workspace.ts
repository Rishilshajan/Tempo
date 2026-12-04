/** TEMPO-009 Phase 4 — Model plans are untrusted, bounded selectors, never authorization. */
import { z } from "zod";
export const workspacePlanSchema = z.object({
  intent: z.enum(["read", "create", "edit", "clarification", "out_of_scope"]),
  message: z.string().max(1000),
  query: z.object({
    mode: z.enum(["none", "recent", "title", "workDate", "dueDate"]),
    title: z.string().max(200).nullable(), date: z.iso.date().nullable(),
  }).strict(),
}).strict();
export const workspaceOutputSchema = z.object({
  kind: z.enum(["answer", "clarification", "out_of_scope"]),
  message: z.string().trim().min(1).max(2000),
  referencedTaskIds: z.array(z.string().max(200)).max(8),
  proposalJson: z.string().max(32000).nullable(),
}).strict();
// Draft requests must carry structured proposal data, not just reassuring prose.
export const workspaceDraftOutputSchema = workspaceOutputSchema.extend({
  proposalJson: z.string().min(1).max(32000),
});
export type WorkspacePlan = z.infer<typeof workspacePlanSchema>;
