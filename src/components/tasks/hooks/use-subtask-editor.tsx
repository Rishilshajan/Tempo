/**
 * TEMPO-007 — use-subtask-editor: state, subscriptions and validated actions for SubtaskEditor.
 * Code map: code-map.md. UI rendering stays in ../detail-subtasks.tsx.
 */
"use client";
import { useState } from "react";
import type { TaskRecord } from "../task-list";
type Step = TaskRecord["subtasks"][number];
/**
 * TEMPO-007-F34 — useSubtaskEditor
 * Purpose: Owns SubtaskEditor's state and effects; reuses existing mutations and shared validation.
 * Used by: SubtaskEditor. Trigger: component mount, live query updates or its form/action events.
 */
export function useSubtaskEditor({ step }: {
  step: Step;
  timezone: string;
  onClose: () => void;
  onSave: (values: {
    title: string;
    dueDate?: string;
    scheduledDate?: string;
  }) => Promise<unknown>;
}) {
  const [title, setTitle] = useState(step.title);
  const [dueDate, setDueDate] = useState(step.dueDate ?? "");
  const [scheduledDate, setScheduledDate] = useState(step.scheduledDate ?? "");
  const [busy, setBusy] = useState(false);
  
  return { title, setTitle, dueDate, setDueDate, scheduledDate, setScheduledDate, busy, setBusy };
}
