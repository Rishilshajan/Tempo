/**
 * TEMPO-007 — use-thread-tasks: state, subscriptions and validated actions for ThreadTasks.
 * Code map: code-map.md. UI rendering stays in ../thread-tasks.tsx.
 */
"use client";
import { useMutation,usePaginatedQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Doc,Id } from "../../../../convex/_generated/dataModel";
import { detailError } from "../detail-shared";
import type { SetTaskCompleted,SetTaskProgress,TaskRecord } from "../task-list";

/**
 * TEMPO-007-F39 — useThreadTasks
 * Purpose: Owns ThreadTasks's state and effects; reuses existing mutations and shared validation.
 * Used by: ThreadTasks. Trigger: component mount, live query updates or its form/action events.
 */
export function useThreadTasks({ task, thread }: {
  task: TaskRecord;
  thread: Doc<"threads">;
  onOpenTask: (id: Id<"tasks">) => void;
  onSetCompleted: SetTaskCompleted;
  onSetProgress: SetTaskProgress;
}) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.taskDetails.threadTasks,
    { taskId: task._id, threadId: thread._id },
    { initialNumItems: 15 },
  );
  const unlink = useMutation(api.taskDetails.unlinkTask);
  const [removing, setRemoving] = useState<string | null>(null);
  /**
 * TEMPO-007-F17 — unlinkTask
 * Purpose: Removes a relationship with a busy guard and visible error handling.
 * Used by: ThreadTasks. Trigger: Unlink is clicked.
 */
async function unlinkTask(id: Id<"tasks">) {
    if (removing) return;
    setRemoving(id);
    try {
      await unlink({ taskId: id, threadId: thread._id });
      toast.success("Task unlinked.");
    } catch (error) {
      detailError(error);
    } finally {
      setRemoving(null);
    }
  }
  
  return { results, status, loadMore, removing, unlinkTask };
}
