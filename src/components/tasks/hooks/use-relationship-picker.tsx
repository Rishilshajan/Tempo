/**
 * TEMPO-007 — use-relationship-picker: state, subscriptions and validated actions for RelationshipPicker.
 * Code map: code-map.md. UI rendering stays in ../thread-relationships.tsx.
 */
"use client";
import { localDateKey } from "@/lib/validation/task";
import { threadSchema } from "@/lib/validation/task-details";
import { useMutation,usePaginatedQuery } from "convex/react";
import { useRef,useState } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { detailError } from "../detail-shared";
import type { TaskRecord } from "../task-list";

/**
 * TEMPO-007-F41 — useRelationshipPicker
 * Purpose: Owns RelationshipPicker's state and effects; reuses existing mutations and shared validation.
 * Used by: RelationshipPicker. Trigger: component mount, live query updates or its form/action events.
 */
export function useRelationshipPicker({ mode, task, threadId, onClose }: {
  mode: "link" | "join" | "connect";
  task: TaskRecord;
  threadId?: Id<"threads">;
  onClose: () => void;
}) {
  const link = useMutation(api.taskDetails.linkTask);
  const create = useMutation(api.taskDetails.createThread);
  const tasks = usePaginatedQuery(
    api.tasks.list,
    mode !== "join"
      ? { view: "all", today: localDateKey(new Date(), task.timezone) }
      : "skip",
    { initialNumItems: 20 },
  );
  const threads = usePaginatedQuery(
    api.taskDetails.listThreads,
    mode === "join" ? {} : "skip",
    { initialNumItems: 20 },
  );
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const name = `${task.title.slice(0, 110)} thread`;
  const request = useRef<{ id: string; requestId: string } | null>(null);
  const source = mode !== "join" ? tasks : threads;
  const options =
    mode !== "join"
      ? tasks.results
          .filter((row) => row._id !== task._id)
          .map((row) => ({ id: row._id, title: row.title }))
      : threads.results.map((row) => ({ id: row._id, title: row.name }));
  const filtered = options.filter((row) =>
    row.title.toLowerCase().includes(search.trim().toLowerCase()),
  );
  /**
 * TEMPO-007-F20 — choose
 * Purpose: Links the selected task/thread with ownership checks performed by the backend.
 * Used by: RelationshipPicker. Trigger: An existing item is selected.
 */
async function choose(id: Id<"tasks"> | Id<"threads">) {
    if (busy) return;
    setBusy(true);
    try {
      if (mode === "connect") {
        const parsed = threadSchema.safeParse({ name });
        if (!parsed.success) throw new Error(parsed.error.issues[0].message);
        if (request.current?.id !== id)
          request.current = { id, requestId: crypto.randomUUID() };
        await create({
          taskId: task._id,
          relatedTaskId: id as Id<"tasks">,
          ...parsed.data,
          requestId: request.current.requestId,
        });
      } else
        await link({
          taskId: mode === "link" ? (id as Id<"tasks">) : task._id,
          threadId: mode === "join" ? (id as Id<"threads">) : threadId!,
        });
      toast.success(
        mode === "join" ? "Task joined the thread." : "Task linked.",
      );
      onClose();
    } catch (error) {
      detailError(error);
    } finally {
      setBusy(false);
    }
  }
  
  return { tasks, threads, search, setSearch, busy, source, options, filtered, choose };
}
