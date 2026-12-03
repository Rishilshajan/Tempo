/**
 * TEMPO-007 — use-detail-subtasks: state, subscriptions and validated actions for DetailSubtasks.
 * Code map: code-map.md. UI rendering stays in ../detail-subtasks.tsx.
 */
"use client";
import { subtaskDetailSchema } from "@/lib/validation/task-details";
import { useMutation } from "convex/react";
import { useRef,useState,type FormEvent } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { detailError } from "../detail-shared";
import type { SetTaskCompleted,TaskRecord } from "../task-list";
/**
 * TEMPO-007-F32 — useDetailSubtasks
 * Purpose: Owns DetailSubtasks's state and effects; reuses existing mutations and shared validation.
 * Used by: DetailSubtasks. Trigger: component mount, live query updates or its form/action events.
 */
export function useDetailSubtasks({ task }: {
  task: TaskRecord;
  onSetCompleted: SetTaskCompleted;
}) {
  const add = useMutation(api.taskDetails.addSubtask);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const complete = task.subtasks.filter(
    (step) => step.completedAt !== undefined,
  ).length;
  /**
 * TEMPO-007-F10 — submit
 * Purpose: Validates the draft and persists through the existing mutation with retry guards.
 * Used by: Owning form onSubmit. Trigger: Enter, save or add submits the form.
 */
async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const parsed = subtaskDetailSchema.safeParse({
      title,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      input.current?.focus();
      return;
    }
    request.current ??= crypto.randomUUID();
    setBusy(true);
    try {
      await add({
        taskId: task._id,
        ...parsed.data,
        requestId: request.current,
      });
      setTitle("");
      request.current = null;
      requestAnimationFrame(() => input.current?.focus());
    } catch (error) {
      detailError(error);
    } finally {
      setBusy(false);
    }
  }
  
  return { title, setTitle, busy, input, complete, submit };
}
