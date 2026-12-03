/**
 * TEMPO-007 — use-create-linked-task: state, subscriptions and validated actions for CreateLinkedTask.
 * Code map: code-map.md. UI rendering stays in ../thread-relationships.tsx.
 */
"use client";
import { useMutation,usePaginatedQuery } from "convex/react";
import { toast } from "sonner";
import type { CreateTaskValues } from "@/lib/validation/task";
import { useRef } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { TaskRecord } from "../task-list";

/**
 * TEMPO-007-F40 — useCreateLinkedTask
 * Purpose: Owns CreateLinkedTask's state and effects; reuses existing mutations and shared validation.
 * Used by: CreateLinkedTask. Trigger: component mount, live query updates or its form/action events.
 */
export function useCreateLinkedTask({ task, threadId, onCreated }: {
  task: TaskRecord;
  onClose: () => void;
  onCreated: (id: Id<"threads">) => void;
  threadId?: Id<"threads">;
}) {
  const createTask = useMutation(api.tasks.create);
  const createThread = useMutation(api.taskDetails.createThread);
  const linkTask = useMutation(api.taskDetails.linkTask);
  const domains = usePaginatedQuery(
    api.domains.list,
    {},
    { initialNumItems: 30 },
  );
  const request = useRef<string | null>(null);
  
  /**
   * TEMPO-007-F46 — createLinkedTask
   * Purpose: Reuses the task creation request key, then links to the selected or a new thread.
   * Used by: CreateLinkedTask form. Trigger: its validated task form submits; failures retain draft/request IDs.
   */
  async function createLinkedTask(values: CreateTaskValues) {
        request.current ??= crypto.randomUUID();
        const relatedTaskId = await createTask({
          ...values,
          domainId: values.domainId as Id<"domains"> | undefined,
        });
        const id = threadId ?? await createThread({
          taskId: task._id,
          relatedTaskId,
          name: values.title.slice(0, 113) + " thread",
          requestId: request.current,
        });
        if (threadId) await linkTask({ taskId: relatedTaskId, threadId });
        toast.success("Task created and linked in a thread.");
        onCreated(id);
  }
  return { domains, createLinkedTask };
}
