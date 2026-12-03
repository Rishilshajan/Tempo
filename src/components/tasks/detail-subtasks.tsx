/**
 * TEMPO-007 — detail-subtasks: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
Dialog,
DialogContent,
DialogDescription,
DialogFooter,
DialogHeader,
DialogTitle,
} from "@/components/ui/dialog";
import {
DropdownMenu,
DropdownMenuContent,
DropdownMenuItem,
DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { localDateKey } from "@/lib/validation/task";
import {
ArrowDown,
ArrowUp,
CheckCheck,
Circle,
CircleCheck,
MoreHorizontal,
Pencil,
Plus,
Trash2,
} from "lucide-react";
import { ConfirmDelete,DetailEmpty,detailError } from "./detail-shared";
import { useDetailSubtasks } from "./hooks/use-detail-subtasks";
import { useSubtaskEditor } from "./hooks/use-subtask-editor";
import { useSubtaskRow } from "./hooks/use-subtask-row";
import type { SetTaskCompleted,TaskRecord } from "./task-list";

type Step = TaskRecord["subtasks"][number];
/**
 * TEMPO-007-F09 — DetailSubtasks
 * Purpose: Renders subtask progress/list and a single inline add form.
 * Used by: TaskDetailWorkspace Subtasks tab. Trigger: The tab opens or a subtask changes.
 */
export function DetailSubtasks({
  task,
  onSetCompleted,
}: {
  task: TaskRecord;
  onSetCompleted: SetTaskCompleted;
}) {
  const { title, setTitle, busy, input, complete, submit } = useDetailSubtasks({ task, onSetCompleted });
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <h3 className="text-[11px] uppercase tracking-wide text-muted-foreground">
            Subtasks ({complete}/{task.subtasks.length})
          </h3>
          <span className="sr-only">
            {complete} of {task.subtasks.length} completed
            {task.subtasks.length
              ? ` · ${Math.round((complete / task.subtasks.length) * 100)}%`
              : ""}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Subtask completion"
          aria-valuemin={0}
          aria-valuemax={task.subtasks.length || 1}
          aria-valuenow={complete}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{
              width: `${task.subtasks.length ? (complete / task.subtasks.length) * 100 : 0}%`,
            }}
          />
        </div>
      </div>
      {!task.subtasks.length && (
        <DetailEmpty icon={<CheckCheck />} title="Break it into smaller steps">
          Add a subtask to keep the next action clear.
        </DetailEmpty>
      )}
      <ol className={task.subtasks.length ? "divide-y divide-border rounded-lg border border-border" : "hidden"}>
        {task.subtasks.map((step, index) => (
          <SubtaskRow
            key={`${step.id}:${step.updatedAt ?? step.title}:${step.completedAt ?? "open"}`}
            task={task}
            step={step}
            index={index}
            onSetCompleted={onSetCompleted}
          />
        ))}
      </ol>
      {task.subtasks.length < 30 ? (
        <form
          onSubmit={submit}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2"
          noValidate
        >
          <Input
            ref={input}
            aria-label="New subtask title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={240}
            placeholder="Add a subtask (press Enter)…"
            disabled={busy}
            className="min-h-10 min-w-0 flex-1"
          />
          <Button
            type="submit"
            variant="outline"
            size="icon"
            className="col-start-2 row-start-1 size-10 shrink-0"
            aria-label="Add subtask"
            disabled={busy}
          >
            <Plus className="size-4" />
          </Button>
        </form>
      ) : (
        <p className="text-xs text-muted-foreground">
          This task has reached the 30-subtask limit.
        </p>
      )}
    </div>
  );
}
/**
 * TEMPO-007-F11 — SubtaskRow
 * Purpose: Owns one step completion, edit, date, reorder and remove controls.
 * Used by: DetailSubtasks. Trigger: A step renders or its action is used.
 */
function SubtaskRow({
  task,
  step,
  index,
  onSetCompleted,
}: {
  task: TaskRecord;
  step: Step;
  index: number;
  onSetCompleted: SetTaskCompleted;
}) {
  const { move, remove, title, setTitle, busy, editing, setEditing, deleting, setDeleting, done, subtaskId, save, run } = useSubtaskRow({ task, step, index, onSetCompleted });
  return (
    <li className="min-w-0 p-2">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-1 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          disabled={busy}
          aria-label={`${done ? "Reopen" : "Complete"} subtask ${step.title}`}
          className="flex size-8 items-center justify-center rounded-full text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() =>
            void run(() => onSetCompleted(task._id, !done, step.id))
          }
        >
          {done ? (
            <CircleCheck className="size-4 text-primary" />
          ) : (
            <Circle className="size-4" />
          )}
        </button>
        <Textarea
          aria-label={`Subtask ${index + 1} title`}
          rows={1}
          value={title}
          disabled={busy}
          maxLength={240}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            if (title.trim() !== step.title)
              void run(() =>
                save({
                  title,
                  dueDate: step.dueDate,
                  scheduledDate: step.scheduledDate,
                }),
              );
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          className={`col-start-2 row-start-1 !min-h-8 min-w-0 resize-none border-transparent bg-transparent px-1 py-1.5 text-xs leading-5 ${done ? "text-muted-foreground line-through" : ""}`}
        />
        <div className="col-start-2 row-start-2 w-fit max-w-full sm:col-start-3 sm:row-start-1">
          <DatePicker
            value={step.dueDate ?? ""}
            onChange={(value) =>
              void run(() =>
                save({
                  title,
                  dueDate: value || undefined,
                  scheduledDate: step.scheduledDate,
                }),
              )
            }
            minDate={localDateKey(new Date(), task.timezone)}
            ariaLabel={`Subtask ${index + 1} date (Optional)`}
            placeholder="Add date"
            disabled={busy}
            className="!w-auto max-w-36 border-transparent bg-muted/40 text-xs"
          />
        </div>
        <div className="col-start-3 row-start-1 sm:col-start-4">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-8"
                  aria-label={`Subtask ${index + 1} options`}
                  disabled={busy}
                />
              }
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => setEditing(true)}>
                <Pencil />
                Edit subtask
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === 0}
                onClick={() =>
                  void run(() =>
                    move({ taskId: task._id, subtaskId, direction: "up" }),
                  )
                }
              >
                <ArrowUp />
                Move up
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === task.subtasks.length - 1}
                onClick={() =>
                  void run(() =>
                    move({ taskId: task._id, subtaskId, direction: "down" }),
                  )
                }
              >
                <ArrowDown />
                Move down
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => setDeleting(true)}
              >
                <Trash2 />
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {editing && (
        <SubtaskEditor
          step={step}
          timezone={task.timezone}
          onClose={() => setEditing(false)}
          onSave={save}
        />
      )}
      {deleting && (
        <ConfirmDelete
          title="Delete subtask?"
          description={`“${step.title}” will be removed. The parent task will stay.`}
          onClose={() => setDeleting(false)}
          onDelete={() => remove({ taskId: task._id, subtaskId })}
        />
      )}
    </li>
  );
}
/**
 * TEMPO-007-F14 — SubtaskEditor
 * Purpose: Renders the step title/date dialog from useSubtaskEditor state and the shared save action.
 * Used by: Owning component in detail-subtasks. Trigger: Its associated render, form or control invokes it.
 */
function SubtaskEditor({
  step,
  timezone,
  onClose,
  onSave,
}: {
  step: Step;
  timezone: string;
  onClose: () => void;
  onSave: (values: {
    title: string;
    dueDate?: string;
    scheduledDate?: string;
  }) => Promise<unknown>;
}) {
  const { title, setTitle, dueDate, setDueDate, scheduledDate, setScheduledDate, busy, setBusy } = useSubtaskEditor({ step, timezone, onClose, onSave });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit subtask</DialogTitle>
          <DialogDescription>
            Dates are optional and use the task’s timezone.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            try {
              await onSave({
                title,
                dueDate: dueDate || undefined,
                scheduledDate: scheduledDate || undefined,
              });
              onClose();
            } catch (error) {
              detailError(error);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="grid gap-2 text-xs">
            Title
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={240}
              disabled={busy}
            />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-xs">Scheduled date</p>
              <DatePicker
                value={scheduledDate}
                onChange={setScheduledDate}
                ariaLabel="Subtask scheduled date"
                minDate={localDateKey(new Date(), timezone)}
                disabled={busy}
              />
            </div>
            <div className="space-y-2">
              <p className="text-xs">Due date</p>
              <DatePicker
                value={dueDate}
                onChange={setDueDate}
                ariaLabel="Subtask due date"
                minDate={localDateKey(new Date(), timezone)}
                disabled={busy}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save subtask"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
