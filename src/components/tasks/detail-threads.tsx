/**
 * TEMPO-007 — detail-threads: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Button } from "@/components/ui/button";
import { GitBranch } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";
import { useDetailThreads } from "./hooks/use-detail-threads";
import type { SetTaskCompleted,SetTaskProgress,TaskRecord } from "./task-list";
import { TaskSelect } from "./task-select";
import { CreateLinkedTask,RelationshipPicker } from "./thread-relationships";
import { ThreadTasks } from "./thread-tasks";
/**
 * TEMPO-007-F15 — DetailThreads
 * Purpose: Selects thread context and offers create-linked/new-thread/existing-task flows.
 * Used by: TaskDetailWorkspace Threads tab. Trigger: The tab opens or a relationship action is selected.
 */
export function DetailThreads({
  task,
  onOpenTask,
  onSetCompleted,
  onSetProgress,
}: {
  task: TaskRecord;
  onOpenTask: (id: Id<"tasks">) => void;
  onSetCompleted: SetTaskCompleted;
  onSetProgress: SetTaskProgress;
}) {
  const { threads, setSelected, dialog, setDialog, current } = useDetailThreads({ task, onOpenTask, onSetCompleted, onSetProgress });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">Threads</h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Connect related tasks and follow their progress.
          </p>
        </div>
        {!!threads?.length && (
          <div className="flex flex-wrap justify-end gap-1">
            <Button
              variant="secondary"
              className="min-h-8 px-2 text-xs"
              onClick={() => setDialog("create")}
            >
              Create linked task
            </Button>
            <Button
              variant="ghost"
              className="min-h-8 px-2 text-xs"
              onClick={() => setDialog(current ? "link" : "connect")}
            >
              Link existing task
            </Button>
          </div>
        )}
      </div>
      {threads === undefined ? (
        <p role="status" className="text-xs text-muted-foreground">
          Loading threads…
        </p>
      ) : !threads.length ? (
        <section className="rounded-xl border border-border bg-muted/20 px-4 py-6 text-center">
          <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <GitBranch className="size-5" aria-hidden="true" />
          </span>
          <h4 className="text-sm font-medium">Keep related tasks together</h4>
          <p className="mx-auto mt-1 max-w-64 text-xs leading-5 text-muted-foreground">
            Create a new task in a thread, or connect a task you already have.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
            <Button
              className="min-h-10 text-xs"
              onClick={() => setDialog("create")}
            >
              Create linked task
            </Button>
            <Button
              variant="outline"
              className="min-h-10 text-xs"
              onClick={() => setDialog("connect")}
            >
              Link existing task
            </Button>
          </div>
        </section>
      ) : (
        current && (
          <>
            {threads.length > 1 && (
              <TaskSelect
                label="Select task thread"
                value={current._id}
                onChange={setSelected}
                options={threads.map((thread) => ({
                  value: thread._id,
                  label: thread.name,
                }))}
              />
            )}
            <section className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="break-words text-sm font-medium [overflow-wrap:anywhere]">
                    {current.name}
                  </h4>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {current.taskCount}{" "}
                    {current.taskCount === 1 ? "task" : "tasks"} linked
                  </p>
                </div>
                <Button
                  variant="secondary"
                  className="min-h-9 shrink-0 px-2 text-xs"
                  onClick={() => setDialog("new")}
                >
                      New thread
                </Button>
              </div>
              {current.description && (
                <p className="whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                  {current.description}
                </p>
              )}
              <ThreadTasks
                key={current._id}
                thread={current}
                task={task}
                onOpenTask={onOpenTask}
                onSetCompleted={onSetCompleted}
                onSetProgress={onSetProgress}
              />
            </section>
          </>
        )
      )}
      {(dialog === "create" || dialog === "new") && (
        <CreateLinkedTask
          threadId={dialog === "new" ? undefined : current?._id}
          task={task}
          onClose={() => setDialog(null)}
          onCreated={(id) => {
            setSelected(id);
            setDialog(null);
          }}
        />
      )}
      {dialog === "link" && current && (
        <RelationshipPicker
          mode="link"
          task={task}
          threadId={current._id}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "connect" && (
        <RelationshipPicker
          mode="connect"
          task={task}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
