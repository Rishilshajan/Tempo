/**
 * TEMPO-007 — thread-tasks: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Button } from "@/components/ui/button";
import { Link2Off } from "lucide-react";
import type { Doc,Id } from "../../../convex/_generated/dataModel";
import { useThreadTasks } from "./hooks/use-thread-tasks";
import type { SetTaskCompleted,SetTaskProgress,TaskRecord } from "./task-list";
import { TaskStatusSelect } from "./task-status";
/**
 * TEMPO-007-F16 — ThreadTasks
 * Purpose: Paginates linked tasks and handles navigation, status and unlink controls.
 * Used by: DetailThreads. Trigger: A thread is selected or a task action runs.
 */
export function ThreadTasks({
  task,
  thread,
  onOpenTask,
  onSetCompleted,
  onSetProgress,
}: {
  task: TaskRecord;
  thread: Doc<"threads">;
  onOpenTask: (id: Id<"tasks">) => void;
  onSetCompleted: SetTaskCompleted;
  onSetProgress: SetTaskProgress;
}) {
  const { results, status, loadMore, removing, unlinkTask } = useThreadTasks({ task, thread, onOpenTask, onSetCompleted, onSetProgress });
  return (
    <div className="space-y-2">
      {status === "LoadingFirstPage" && (
        <p role="status" className="text-xs text-muted-foreground">
          Loading linked tasks…
        </p>
      )}
      <ul className="space-y-2">
        {results.map((related) => (
          <li
            key={related._id}
            className={`flex min-w-0 flex-wrap items-center gap-1 rounded-md px-2 py-1.5 ${related._id === task._id ? "bg-primary/5" : "bg-card"}`}
          >
            <button
              type="button"
              className="min-h-8 min-w-0 flex-1 truncate text-left text-xs font-medium hover:text-primary"
              title={related.title}
              onClick={() => {
                if (related._id !== task._id) onOpenTask(related._id);
              }}
            >
              {related.title}
              {related._id === task._id && (
                <span className="ml-1 text-[10px] font-normal text-primary">
                  (Current)
                </span>
              )}
            </button>
            <TaskStatusSelect
              task={related}
              onSetCompleted={onSetCompleted}
              onSetProgress={onSetProgress}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-8 shrink-0"
              aria-label={`Remove ${related.title} from thread`}
              disabled={removing !== null}
              onClick={() => void unlinkTask(related._id)}
            >
              <Link2Off className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <Button
          variant="outline"
          className="w-full text-xs"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(15)}
        >
          {status === "LoadingMore" ? "Loading…" : "Load more linked tasks"}
        </Button>
      )}
    </div>
  );
}
