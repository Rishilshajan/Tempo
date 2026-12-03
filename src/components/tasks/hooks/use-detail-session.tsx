/**
 * TEMPO-007 — use-detail-session: state, subscriptions and validated actions for DetailSession.
 * Code map: code-map.md. UI rendering stays in ../task-detail-sheet.tsx.
 */
"use client";
import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
type SetTaskCompleted,
type SetTaskProgress
} from "../task-list";
type Actions = {
  onSetCompleted: SetTaskCompleted;
  onSetProgress: SetTaskProgress;
};
/**
 * TEMPO-007-F44 — useDetailSession
 * Purpose: Owns DetailSession's state and effects; reuses existing mutations and shared validation.
 * Used by: DetailSession. Trigger: component mount, live query updates or its form/action events.
 */
export function useDetailSession({ initialId }: Actions & { initialId: Id<"tasks">; onClose: () => void }) {
  const [history, setHistory] = useState<Id<"tasks">[]>([initialId]);
  const id = history[history.length - 1];
  const task = useQuery(api.tasks.get, { id });
  
  return { history, setHistory, id, task };
}

/**
 * TEMPO-007-F45 — useTaskDetailActions
 * Purpose: Owns the legacy shared schedule editor visibility.
 * Used by: TaskDetailActions. Trigger: its edit/cancel/save controls change visibility.
 */
export function useTaskDetailActions() {
  const [editing, setEditing] = useState(false);
  return { editing, setEditing };
}
