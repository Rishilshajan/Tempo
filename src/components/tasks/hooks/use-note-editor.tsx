/**
 * TEMPO-007 — use-note-editor: state, subscriptions and validated actions for NoteEditor.
 * Code map: code-map.md. UI rendering stays in ../detail-notes.tsx.
 */
"use client";
import { noteSchema } from "@/lib/validation/task-details";
import { useMutation } from "convex/react";
import { useRef,useState,type FormEvent } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { detailError } from "../detail-shared";
import type { TaskRecord } from "../task-list";

/**
 * TEMPO-007-F36 — useNoteEditor
 * Purpose: Owns NoteEditor's state and effects; reuses existing mutations and shared validation.
 * Used by: NoteEditor. Trigger: component mount, live query updates or its form/action events.
 */
export function useNoteEditor({ task, note, onClose }: {
  task: TaskRecord;
  note?: Doc<"notes">;
  onClose: () => void;
}) {
  const save = useMutation(api.taskDetails.saveNote);
  const [title, setTitle] = useState(note?.title ?? "");
  const [content, setContent] = useState(note?.content ?? "");
  const type = note?.type ?? "general";
  const [busy, setBusy] = useState(false);
  const request = useRef<string | null>(null);
  /**
 * TEMPO-007-F25 — submit
 * Purpose: Validates the draft and persists through the existing mutation with retry guards.
 * Used by: Owning form onSubmit. Trigger: Enter, save or add submits the form.
 */
async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const parsed = noteSchema.safeParse({ title, content, type });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0].message);
      return;
    }
    request.current ??= crypto.randomUUID();
    setBusy(true);
    try {
      await save({
        taskId: task._id,
        ...(note ? { noteId: note._id } : {}),
        ...parsed.data,
        requestId: request.current,
      });
      toast.success(note ? "Note updated." : "Note added.");
      onClose();
    } catch (error) {
      detailError(error);
    } finally {
      setBusy(false);
    }
  }
  
  return { title, setTitle, content, setContent, type, busy, submit };
}
