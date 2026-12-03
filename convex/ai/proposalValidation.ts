/** TEMPO-009 Phase 2 — Convert owner-resolved proposals into existing form values without persisting tasks. */
import type { Infer } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { createTaskSchema, editTaskSchema, sameTaskValue, type CreateTaskValues } from "../../src/lib/validation/task";
import type { AiProposal, EditProposal } from "../../src/lib/validation/ai-proposal";
import { clarify, fingerprint, resolveDomain, resolveTask, taskSnapshot } from "./proposalHelpers";
import { proposalResult } from "./proposalContracts";

type Context = Pick<QueryCtx, "db" | "auth">;
type Clarification = Extract<Infer<typeof proposalResult>, { kind: "clarification" }>;
export type PreparedProposal = {
  kind: "create" | "edit"; values: CreateTaskValues; taskId?: Id<"tasks">;
  baseline: string; domainBaseline: string; domainLabel: string;
  editScope?: "this" | "future"; stepKeys: string[]; expectedStepIds: string[]; changedFields: string[];
};

/** TEMPO-009-F24 — Original edit values explicitly whitelist task-form fields; runtime metadata is never editable. */
export function taskFormValues(task: Doc<"tasks">, steps: Awaited<ReturnType<typeof taskSnapshot>>["steps"], requestId: string): CreateTaskValues {
  return {
    title: task.title, priority: task.priority, schedule: task.schedule, timezone: task.timezone, requestId,
    ...(task.description !== undefined ? { description: task.description } : {}),
    ...(task.domainId ? { domainId: task.domainId } : {}),
    ...(task.estimatedMinutes !== undefined ? { estimatedMinutes: task.estimatedMinutes } : {}),
    ...(task.recurrence ? { recurrence: task.recurrence } : {}),
    ...(task.multiDay !== undefined ? { multiDay: task.multiDay } : {}),
    ...(task.allowOverlap !== undefined ? { allowOverlap: task.allowOverlap } : {}),
    subtasks: steps.map(step => ({ title: step.title, ...(step.dueDate ? { dueDate: step.dueDate } : {}) })),
  };
}

/** TEMPO-009-F25 — Missing fields remain missing; null only clears explicitly nullable optional fields. */
function mergeFields(original: Record<string, unknown>, patch: Record<string, unknown>) {
  const values = { ...original };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete values[key];
    else if (value !== undefined) values[key] = value;
  }
  return values;
}

/** TEMPO-009-F26 — Granular step operations retain unmentioned steps/IDs and reject cross-task or repeated keys. */
function applySteps(original: CreateTaskValues["subtasks"], keys: string[], changes: EditProposal["subtaskChanges"], requestId: string) {
  let rows = original.map((step, index) => ({ ...step, key: keys[index] }));
  const touched = new Set<string>();
  for (const [index, change] of (changes ?? []).entries()) {
    if (change.op === "add") {
      rows.push({ title: change.title, ...(change.dueDate ? { dueDate: change.dueDate } : {}), key: `new:${requestId}:${index}` });
      continue;
    }
    const position = rows.findIndex(row => row.key === change.key);
    if (position < 0 || touched.has(change.key)) return clarify("subtaskChanges", "Choose each existing subtask once from this task.");
    touched.add(change.key);
    if (change.op === "remove") rows = rows.filter(row => row.key !== change.key);
    else {
      const row = { ...rows[position] };
      if (change.title !== undefined) row.title = change.title;
      if (change.dueDate === null) delete row.dueDate;
      else if (change.dueDate !== undefined) row.dueDate = change.dueDate;
      rows[position] = row;
    }
  }
  return { subtasks: rows.map(({ key: _, ...step }) => step), keys: rows.map(row => row.key) };
}

/** TEMPO-009-F27 — Shared task schemas return field-specific issues rather than invented required values. */
export function validationIssues(issues: { path: PropertyKey[]; message: string }[]): Clarification {
  return { kind: "clarification", issues: issues.slice(0, 10).map(issue => ({ path: issue.path.map(String).join("."), message: issue.message })), choices: [] };
}

/** TEMPO-009-F28 — Prepare resolves owned references and reuses authoritative creation/edit rules. No task writes. */
export async function validateProposal(ctx: Context, ownerId: string, proposal: AiProposal, requestId: string): Promise<PreparedProposal | Clarification> {
  if (proposal.questions.length) return { kind: "clarification", issues: proposal.questions.map(message => ({ path: "questions", message })), choices: [] };
  if (proposal.kind === "clarification") return clarify("questions", "Clarify the requested task details.");
  let task: Doc<"tasks"> | undefined;
  let original: CreateTaskValues | undefined;
  let expectedStepIds: string[] = [];
  let stepKeys: string[] = [];
  let baseline = fingerprint(null);
  if (proposal.kind === "edit") {
    const resolved = await resolveTask(ctx, ownerId, proposal.target);
    if (!resolved) return clarify("target", "Choose an available task.");
    if ("kind" in resolved) return resolved;
    task = resolved;
    if ((task.recurrence || proposal.changes.recurrence) && !proposal.editScope) return clarify("editScope", "Choose this occurrence or this and future occurrences.");
    const snapshot = await taskSnapshot(ctx, task, proposal.editScope ?? "this");
    baseline = snapshot.baseline;
    expectedStepIds = snapshot.steps.map(step => step.id);
    original = taskFormValues(task, snapshot.steps, requestId);
    stepKeys = [...expectedStepIds];
  }
  const selector = proposal.domain ?? (task?.domainId ? { by: "id" as const, value: task.domainId } : undefined);
  const domain = await resolveDomain(ctx, ownerId, selector);
  if (domain && "kind" in domain) return domain;
  let values = mergeFields(original ? { ...original } : { requestId, subtasks: [] }, proposal.kind === "create" ? proposal.values : proposal.changes);
  if (domain) values.domainId = domain._id;
  else delete values.domainId;
  if (proposal.kind === "edit" && original) {
    const steps = applySteps(original.subtasks, stepKeys, proposal.subtaskChanges, requestId);
    if ("kind" in steps) return steps;
    values = { ...values, subtasks: steps.subtasks };
    stepKeys = steps.keys;
    if (stepKeys.length !== new Set(stepKeys).size || stepKeys.some(key => !key || key.length > 200)) return clarify("subtaskChanges", "Reopen the task editor to review subtask identities.");
    if (task?.status === "completed" && (!sameTaskValue(task.schedule, values.schedule) || task.timezone !== values.timezone)) return clarify("schedule", "Reopen the task before changing its schedule.");
    if (task?.recurrence && proposal.editScope !== "future" && !sameTaskValue(task.recurrence, values.recurrence)) return clarify("editScope", "Choose this and future occurrences to change repeat settings.");
  }
  const schema = proposal.kind === "edit" && original
    ? editTaskSchema(original, stepKeys, expectedStepIds, proposal.editScope !== "future" && !!task?.recurrence)
    : createTaskSchema;
  const parsed = schema.safeParse(values);
  if (!parsed.success) return validationIssues(parsed.error.issues);
  const changedFields = original ? Object.keys(createTaskSchema.shape).filter(key => key !== "requestId" && !sameTaskValue(original[key as keyof CreateTaskValues], parsed.data[key as keyof CreateTaskValues])) : Object.keys(parsed.data).filter(key => key !== "requestId");
  if (original && changedFields.length === 0) return clarify("changes", "There are no changes to review.");
  return { kind: proposal.kind, values: parsed.data, baseline, domainBaseline: fingerprint(domain), domainLabel: domain?.name ?? "Uncategorized",
    ...(task ? { taskId: task._id, editScope: proposal.kind === "edit" ? proposal.editScope ?? "this" : "this" } : {}),
    stepKeys, expectedStepIds, changedFields };
}
