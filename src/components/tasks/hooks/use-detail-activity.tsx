/**
 * TEMPO-007 — use-detail-activity: state, subscriptions and validated actions for DetailActivity.
 * Code map: code-map.md. UI rendering stays in ../detail-activity.tsx.
 */
"use client";
import { usePaginatedQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { TaskRecord } from "../task-list";

/**
 * TEMPO-007-F37 — useDetailActivity
 * Purpose: Owns DetailActivity's state and effects; reuses existing mutations and shared validation.
 * Used by: DetailActivity. Trigger: component mount, live query updates or its form/action events.
 */
export function useDetailActivity({ task }: { task: TaskRecord }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.taskDetails.listActivity,
    { taskId: task._id },
    { initialNumItems: 20 },
  );
  
  return { results, status, loadMore };
}
