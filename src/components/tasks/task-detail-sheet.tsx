/**
 * TEMPO-007 — task-detail-sheet: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Button } from "@/components/ui/button";
import {
Sheet,
SheetClose,
SheetContent,
SheetDescription,
SheetHeader,
SheetTitle,
} from "@/components/ui/sheet";
import { CalendarDays,X } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { useDetailSession, useTaskDetailActions } from "./hooks/use-detail-session";
import { TaskDetailWorkspace } from "./task-detail-workspace";
import {
TaskList,
type SetTaskCompleted,
type SetTaskProgress,
type TaskRecord,
} from "./task-list";
import { TaskScheduleForm } from "./task-schedule-form";

type Actions = {
  onSetCompleted: SetTaskCompleted;
  onSetProgress: SetTaskProgress;
};
/**
 * TEMPO-007-F01 — TaskDetailSheet
 * Purpose: Opens the responsive detail sheet and retains mobile full-screen navigation.
 * Used by: TodaySurface. Trigger: A task is opened or the sheet closes.
 */
export function TaskDetailSheet({
  id,
  onClose,
  ...actions
}: Actions & { id: Id<"tasks"> | null; onClose: () => void }) {
  return (
    <Sheet
      open={id !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        data-task-detail-drawer=""
        showCloseButton={false}
        className="!inset-y-auto !top-0 !left-0 !right-auto !h-dvh !w-dvw !max-w-none gap-0 overflow-hidden bg-card sm:!left-auto sm:!right-0 sm:!w-full sm:!max-w-[640px] lg:!max-w-[760px]"
      >
        {id && <DetailSession key={id} initialId={id} onClose={onClose} {...actions} />}
      </SheetContent>
    </Sheet>
  );
}
/**
 * TEMPO-007-F02 — DetailSession
 * Purpose: Loads the selected task and tracks linked-task navigation history.
 * Used by: TaskDetailSheet. Trigger: The selected task or history changes.
 */
function DetailSession({
  initialId,
  onClose,
  ...actions
}: Actions & { initialId: Id<"tasks">; onClose: () => void }) {
  const { history, setHistory, id, task } = useDetailSession({ initialId, onClose, ...actions });
  if (!task)
    return (
      <>
        <SheetHeader className="border-b border-border pr-14">
          <SheetTitle>Task details</SheetTitle>
          <SheetDescription>
            {task === undefined
              ? "Loading your task…"
              : "This task is no longer available."}
          </SheetDescription>
        </SheetHeader>
        <SheetClose
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute right-3 top-3"
              aria-label="Close task details"
            />
          }
        >
          <X className="size-4" />
        </SheetClose>
        <p
          role={task === undefined ? "status" : "alert"}
          className="p-5 text-sm text-muted-foreground"
        >
          {task === undefined
            ? "Loading task…"
            : "It may have been removed or you may no longer have access."}
        </p>
        {history.length > 1 && (
          <Button
            variant="outline"
            className="mx-5"
            onClick={() => setHistory((previous) => previous.slice(0, -1))}
          >
            Back to previous task
          </Button>
        )}
      </>
    );
  return (
    <TaskDetailWorkspace
      key={id}
      task={task}
      onDeleted={onClose}
      {...actions}
      onOpenTask={(next) => setHistory((previous) => [...previous, next])}
      onBack={
        history.length > 1
          ? () => setHistory((previous) => previous.slice(0, -1))
          : undefined
      }
    />
  );
}

/**
 * TEMPO-007-F03 — TaskDetailContent
 * Purpose: Handles TaskDetailContent within its owning detail component.
 * Used by: Owning component in task-detail-sheet. Trigger: Its associated render, form or control invokes it.
 */
export function TaskDetailContent({
  task,
  onSetCompleted,
  onSetProgress,
  onReschedule,
}: Actions & {
  task: TaskRecord;
  onReschedule: (schedule: TaskRecord["schedule"]) => Promise<unknown>;
}) {
  const { editing, setEditing } = useTaskDetailActions();
  return (
    <div className="space-y-5">
      <TaskList
        tasks={[task]}
        isToday={false}
        onSetCompleted={onSetCompleted}
        onSetProgress={onSetProgress}
      />
      {task.status === "open" &&
        (editing ? (
          <TaskScheduleForm
            task={task}
            onReschedule={onReschedule}
            onCancel={() => setEditing(false)}
            onSaved={() => setEditing(false)}
          />
        ) : (
          <Button
            variant="secondary"
            className="min-h-10 w-full"
            onClick={() => setEditing(true)}
          >
            <CalendarDays />
            Reschedule task
          </Button>
        ))}
    </div>
  );
}
