/** TEMPO-009 Phase 4 — Internal owner-only bounded read context, never a workspace dump or task write. */
import { ConvexError, v, type Infer } from "convex/values";
import { internalQuery } from "../_generated/server";
import { subtaskSnapshot } from "../taskDetailHelpers";
import { taskSchedule } from "../taskFields";
import { proposalOwner } from "./proposalHelpers";
import { workspacePlanSchema } from "../../src/lib/validation/ai-workspace";
import type { Doc } from "../_generated/dataModel";
const selection = v.object({ mode: v.union(v.literal("none"), v.literal("recent"), v.literal("title"), v.literal("workDate"), v.literal("dueDate")), title: v.union(v.string(), v.null()), date: v.union(v.string(), v.null()) });
export const workspaceContext = v.object({
  domains: v.array(v.object({ id: v.id("domains"), name: v.string() })),
  tasks: v.array(v.object({ id: v.id("tasks"), title: v.string(), description: v.string(), status: v.string(), priority: v.string(), timezone: v.string(), workDate: v.string(), schedule: taskSchedule,
    domainId: v.union(v.id("domains"), v.null()), recurrence: v.boolean(),
    subtasks: v.array(v.object({ key: v.string(), title: v.string(), completed: v.boolean(), dueDate: v.union(v.string(), v.null()) })) })),
  truncated: v.boolean(), descriptionTruncated: v.boolean(),
});
/** TEMPO-009-F56 — Provider calls only after in-scope intent; auth owner scopes every index and parent task. */
export const lookup = internalQuery({
  args: { query: selection, selectedTaskReference: v.optional(v.string()) }, returns: workspaceContext,
  handler: async (ctx, { query, selectedTaskReference }): Promise<Infer<typeof workspaceContext>> => {
    const ownerId = await proposalOwner(ctx);
    const checked = workspacePlanSchema.shape.query.safeParse(query);
    if (!checked.success || (selectedTaskReference !== undefined && !/^[A-Za-z0-9_-]{1,200}$/.test(selectedTaskReference)) || (!selectedTaskReference && ((query.mode === "title" && !query.title?.trim()) || (["workDate", "dueDate"].includes(query.mode) && !query.date)))) throw new ConvexError("Choose a valid task search.");
    const domains = await ctx.db.query("domains").withIndex("by_ownerId", q => q.eq("ownerId", ownerId)).take(51);
    let rows: Doc<"tasks">[];
    if (selectedTaskReference) {
      const id = ctx.db.normalizeId("tasks", selectedTaskReference);
      const selected = id ? await ctx.db.get(id) : null;
      rows = selected?.ownerId === ownerId && !selected.recurrenceCancelled ? [selected] : [];
    } else if (query.mode === "none") rows = [];
    else if (query.mode === "title") rows = await ctx.db.query("tasks").withSearchIndex("search_title", q => q.search("title", query.title!).eq("ownerId", ownerId)).take(9);
    else if (query.mode === "workDate") rows = await ctx.db.query("tasks").withIndex("by_ownerId_and_workDate", q => q.eq("ownerId", ownerId).eq("workDate", query.date!)).take(9);
    else if (query.mode === "dueDate") rows = await ctx.db.query("tasks").withIndex("by_ownerId_and_schedule_type_and_schedule_dueDate", q => q.eq("ownerId", ownerId).eq("schedule.type", "flexible").eq("schedule.dueDate", query.date!)).take(9);
    else rows = await ctx.db.query("tasks").withIndex("by_ownerId", q => q.eq("ownerId", ownerId)).order("desc").take(9);
    const result: Infer<typeof workspaceContext> = { domains: domains.slice(0, 50).map(domain => ({ id: domain._id, name: domain.name })), tasks: [], truncated: domains.length > 50 || rows.length > 8, descriptionTruncated: false };
    for (const task of rows.slice(0, 8)) {
      if (task.ownerId !== ownerId || task.recurrenceCancelled) continue;
      const steps = await subtaskSnapshot(ctx, task);
      result.descriptionTruncated ||= (task.description?.length ?? 0) > 500;
      result.tasks.push({ id: task._id, title: task.title, description: task.description?.slice(0, 500) ?? "", status: task.status, priority: task.priority, timezone: task.timezone, workDate: task.workDate, schedule: task.schedule, domainId: task.domainId ?? null, recurrence: Boolean(task.recurrence),
        subtasks: steps.slice(0, 30).map(step => ({ key: step.id, title: step.title, completed: step.completedAt !== undefined, dueDate: step.dueDate ?? null })) });
    }
    while (JSON.stringify(result).length > 14000 && result.tasks.length) { result.tasks.pop(); result.truncated = true; }
    if (JSON.stringify(result).length > 14000) { result.domains = result.domains.slice(0, 20); result.truncated = true; }
    return result;
  },
});
