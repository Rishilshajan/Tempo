/**
 * TEMPO-007 — use-subtask-row: state, subscriptions and validated actions for SubtaskRow.
 * Code map: code-map.md. UI rendering stays in ../detail-subtasks.tsx.
 */
"use client";
import { subtaskDetailSchema } from "@/lib/validation/task-details";
import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { detailError } from "../detail-shared";
import type { SetTaskCompleted,TaskRecord } from "../task-list";
type Step = TaskRecord["subtasks"][number];
/**
 * TEMPO-007-F33 — useSubtaskRow
 * Purpose: Owns SubtaskRow's state and effects; reuses existing mutations and shared validation.
 * Used by: SubtaskRow. Trigger: component mount, live query updates or its form/action events.
 */
export function useSubtaskRow({ task, step }: {
  task: TaskRecord;
  step: Step;
  index: number;
  onSetCompleted: SetTaskCompleted;
}) {
  const update = useMutation(api.taskDetails.updateSubtask);
  const move = useMutation(api.taskDetails.moveSubtask);
  const remove = useMutation(api.taskDetails.deleteSubtask);
  const [title, setTitle] = useState(step.title);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const done = step.completedAt !== undefined;
  const subtaskId = step.id as Id<"subtasks">;
  /**
 * TEMPO-007-F12 — save
 * Purpose: Validates title/dates through subtaskDetailSchema and updates one owned step.
 * Used by: Owning component in detail-subtasks. Trigger: Its associated render, form or control invokes it.
 */
async function save(values: {
    title: string;
    dueDate?: string;
    scheduledDate?: string;
  }) {
    const parsed = subtaskDetailSchema.safeParse(values);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0].message);
    }
    await update({ taskId: task._id, subtaskId, ...parsed.data });
  }
  /**
 * TEMPO-007-F13 — run
 * Purpose: Wraps step actions with busy/error handling and always releases the saving state.
 * Used by: Owning component in detail-subtasks. Trigger: Its associated render, form or control invokes it.
 */
async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      detailError(error);
    } finally {
      setBusy(false);
    }
  }
  
  return { move, remove, title, setTitle, busy, editing, setEditing, deleting, setDeleting, done, subtaskId, save, run };
}
