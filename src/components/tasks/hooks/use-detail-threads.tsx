/**
 * TEMPO-007 — use-detail-threads: state, subscriptions and validated actions for DetailThreads.
 * Code map: code-map.md. UI rendering stays in ../detail-threads.tsx.
 */
"use client";
import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { SetTaskCompleted,SetTaskProgress,TaskRecord } from "../task-list";

/**
 * TEMPO-007-F38 — useDetailThreads
 * Purpose: Owns DetailThreads's state and effects; reuses existing mutations and shared validation.
 * Used by: DetailThreads. Trigger: component mount, live query updates or its form/action events.
 */
export function useDetailThreads({ task }: {
  task: TaskRecord;
  onOpenTask: (id: Id<"tasks">) => void;
  onSetCompleted: SetTaskCompleted;
  onSetProgress: SetTaskProgress;
}) {
  const threads = useQuery(api.taskDetails.threadsForTask, {
    taskId: task._id,
  });
  const [selected, setSelected] = useState<string>("");
  const [dialog, setDialog] = useState<"create" | "new" | "link" | "connect" | null>(
    null,
  );
  const current =
    threads?.find((thread) => thread._id === selected) ?? threads?.[0];
  
  return { threads, setSelected, dialog, setDialog, current };
}
