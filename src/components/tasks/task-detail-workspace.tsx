/**
 * TEMPO-007 — task-detail-workspace: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SheetClose,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowLeft,
  MoreHorizontal,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { DetailSummary } from "./detail-summary";
import { DetailActivity } from "./detail-activity";
import { DetailNotes } from "./detail-notes";
import { ConfirmDelete } from "./detail-shared";
import { DetailSubtasks } from "./detail-subtasks";
import { DetailThreads } from "./detail-threads";
import { EditTaskSheet } from "./edit-task-sheet";
import { TaskRescheduleCalendar } from "./task-reschedule-calendar";

import { useTaskDetailWorkspace } from "./hooks/use-task-detail-workspace";
/**
 * TEMPO-007-F04 — TaskDetailWorkspace
 * Purpose: Composes summary, desktop tabs, mobile sections and fixed footer actions.
 * Used by: DetailSession. Trigger: The loaded task renders or a section/action changes.
 */
export function TaskDetailWorkspace(input: Parameters<typeof useTaskDetailWorkspace>[0]) {
 const model=useTaskDetailWorkspace(input);
 const { task, onSetCompleted, onSetProgress, onOpenTask, onBack, onDeleted, tab, setTab, mobileSectionOpen, setMobileSectionOpen, mobileSectionId, mobileBack, sections, dialog, setDialog, busy, remove, reschedule, completedSteps, today, completeTask }=model;
 return (
    <>
      <div
        className={`min-h-0 flex-1 sm:contents ${mobileSectionOpen ? "flex flex-col overflow-hidden" : "overflow-y-auto"}`}
      >
        <header className="shrink-0 border-b border-border pt-[max(1rem,env(safe-area-inset-top))]">
          <div className="flex items-start justify-between gap-3 px-4 pb-3 sm:px-5">
            <div className="min-w-0 flex-1">
              <SheetTitle
                title={task.title}
                className="line-clamp-2 break-words text-lg font-semibold leading-7 [overflow-wrap:anywhere]"
              >
                {task.title}
              </SheetTitle>
              <SheetDescription className="sr-only">
                Task details, subtasks, thread, activity, and notes.
              </SheetDescription>
            </div>
            <div className="flex shrink-0 items-center">
              {onBack && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-9"
                  onClick={onBack}
                  aria-label="Back to previous task"
                >
                  <ArrowLeft className="size-4" />
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-9"
                      aria-label="Task actions"
                      disabled={busy}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  <DropdownMenuItem onClick={() => setDialog("edit")}>
                    <Pencil />
                    Edit task
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => setDialog("delete")}
                  >
                    <Trash2 />
                    Delete task
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <SheetClose
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-9"
                    aria-label="Close task details"
                  />
                }
              >
                <X className="size-4" />
              </SheetClose>
            </div>
          </div>
          <div className={mobileSectionOpen ? "hidden sm:block" : ""}><DetailSummary model={model} /></div>
        </header>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            if (typeof value === "string") setTab(value);
          }}
          className={`flex min-h-0 flex-col sm:flex-1 ${mobileSectionOpen ? "flex-1" : "flex-none"}`}
        >
          {!mobileSectionOpen ? (
            <nav
              aria-label="Task detail sections"
              className="grid grid-cols-2 gap-2 p-4 sm:hidden"
            >
              {sections.map(({ value, label, icon: Icon, count }) => (
                <button
                  key={value}
                  id={`${mobileSectionId}-${value}`}
                  type="button"
                  className="flex min-h-14 items-center justify-center gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs font-medium hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => {
                    setTab(value);
                    setMobileSectionOpen(true);
                    requestAnimationFrame(() => mobileBack.current?.focus());
                  }}
                >
                  <Icon className="size-5 text-primary" aria-hidden="true" />
                  <span>
                    {label}
                    {count !== undefined && (
                      <Badge variant="secondary" className="ml-1.5 h-5 min-w-5 rounded-full px-1.5 text-[10px] tabular-nums">
                        {count}
                      </Badge>
                    )}
                  </span>
                </button>
              ))}
            </nav>
          ) : (
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2 sm:hidden">
              <Button
                ref={mobileBack}
                variant="ghost"
                size="icon"
                aria-label="Back to task details"
                className="size-10"
                onClick={() => {
                  setMobileSectionOpen(false);
                  requestAnimationFrame(() =>
                    document
                      .getElementById(`${mobileSectionId}-${tab}`)
                      ?.focus(),
                  );
                }}
              >
                <ArrowLeft className="size-4" />
              </Button>
              <span className="ml-auto text-xs font-medium">
                {sections.find((section) => section.value === tab)?.label}
              </span>
            </div>
          )}
          <TabsList aria-label="Task details tabs" className="hidden sm:grid">
            <TabsTrigger value="subtasks">
              Subtasks{" "}
              <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1.5 text-[10px] tabular-nums">
                {completedSteps}/{task.subtasks.length}
              </Badge>
            </TabsTrigger>
            <TabsTrigger value="thread">
              Threads
              {(task.threadCount ?? 0) > 0 && (
                <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1.5 text-[10px] tabular-nums">{task.threadCount}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="activity">Activity</TabsTrigger>
            <TabsTrigger value="notes">
              Notes
              {(task.notesCount ?? 0) > 0 && (
                <Badge variant="secondary" className="h-5 min-w-5 rounded-full px-1.5 text-[10px] tabular-nums">{task.notesCount}</Badge>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent
            value="subtasks"
            className={mobileSectionOpen ? "" : "hidden sm:block"}
          >
            {tab === "subtasks" && (
              <DetailSubtasks task={task} onSetCompleted={onSetCompleted} />
            )}
          </TabsContent>
          <TabsContent
            value="thread"
            className={mobileSectionOpen ? "" : "hidden sm:block"}
          >
            {tab === "thread" && (
              <DetailThreads
                task={task}
                onOpenTask={onOpenTask}
                onSetCompleted={onSetCompleted}
                onSetProgress={onSetProgress}
              />
            )}
          </TabsContent>
          <TabsContent
            value="activity"
            className={mobileSectionOpen ? "" : "hidden sm:block"}
          >
            {tab === "activity" && <DetailActivity task={task} />}
          </TabsContent>
          <TabsContent
            value="notes"
            className={mobileSectionOpen ? "" : "hidden sm:block"}
          >
            {tab === "notes" && <DetailNotes task={task} />}
          </TabsContent>
        </Tabs>
      </div>
      <footer className="shrink-0 space-y-2 border-t border-border bg-muted/20 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Button
            className="min-h-11 text-xs"
            onClick={() => void completeTask()}
            disabled={busy || task.recurrencePlanned}
          >
            {busy
              ? "Saving…"
              : task.status === "completed"
                ? "Reopen task"
                : "Mark complete"}
          </Button>
          <TaskRescheduleCalendar
            task={task}
            disabled={busy || task.status === "completed"}
            onReschedule={(schedule) => reschedule({ id: task._id, schedule })}
          />
        </div>
        {task.status === "open" && task.workDate && task.workDate <= today && (
          <p className="text-[10px] leading-4 text-muted-foreground">
            {task.lastRolledOn && task.originalWorkDate
              ? `Rolled forward ×${task.rollForwardCount ?? 1} from ${task.originalWorkDate}. Working date: ${task.workDate}.`
              : task.workDate < today
                ? `Carried forward from ${task.workDate}.`
                : "Roll forward tomorrow if unfinished."}{" "}
            The original deadline stays unchanged.
          </p>
        )}
      </footer>
      {dialog === "delete" && (
        <ConfirmDelete
          title="Delete task?"
          description={`“${task.title}” and its subtasks and notes will be permanently deleted.`}
          confirmLabel="Delete task"
          onClose={() => setDialog(null)}
          onDelete={async () => {
            await remove({ id: task._id });
            toast.success("Task deleted.");
            onDeleted();
          }}
        />
      )}
      {dialog === "edit" && (
        <EditTaskSheet task={task} onClose={() => setDialog(null)} />
      )}
    </>
  );
}
