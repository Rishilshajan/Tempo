/**
 * TEMPO-007 — use-detail-notes: state, subscriptions and validated actions for DetailNotes.
 * Code map: code-map.md. UI rendering stays in ../detail-notes.tsx.
 */
"use client";
import { useMutation,usePaginatedQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import type { TaskRecord } from "../task-list";

/**
 * TEMPO-007-F35 — useDetailNotes
 * Purpose: Owns DetailNotes's state and effects; reuses existing mutations and shared validation.
 * Used by: DetailNotes. Trigger: component mount, live query updates or its form/action events.
 */
export function useDetailNotes({ task }: { task: TaskRecord }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.taskDetails.listNotes,
    { taskId: task._id },
    { initialNumItems: 10 },
  );
  const remove = useMutation(api.taskDetails.deleteNote);
  const [editor, setEditor] = useState<Doc<"notes"> | "new" | null>(null);
  const [deleting, setDeleting] = useState<Doc<"notes"> | null>(null);
  
  return { results, status, loadMore, remove, editor, setEditor, deleting, setDeleting };
}
