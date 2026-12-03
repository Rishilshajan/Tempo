/**
 * TEMPO-007 — detail-summary: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Activity, CalendarDays, ChevronDown, CircleDot, Clock3, Flag, Layers, Repeat2 } from "lucide-react";
import { DomainLabel } from "@/components/domains/domain-appearance";
import { taskTimestamp } from "@/lib/task-datetime";
import { formatMinutes } from "@/lib/today-model";
import { DescriptionPreview } from "./description-preview";
import { DetailRow } from "./detail-shared";
import { PriorityLabel } from "./task-select";
import { TaskPill, TaskStatusSelect } from "./task-status";
import type { useTaskDetailWorkspace } from "./hooks/use-task-detail-workspace";

type Model = ReturnType<typeof useTaskDetailWorkspace>;

/**
 * TEMPO-007-F07 — DetailSummary
 * Purpose: Shows status, priority, domain and schedule; desktop extra metadata expands on demand.
 * Used by: TaskDetailWorkspace. Trigger: The task summary renders or More details toggles.
 */
export function DetailSummary({ model }: { model: Model }) {
  const { task, busy, setBusy, onSetCompleted, onSetProgress, scheduleText } = model;
  return (
    <div className="space-y-3 px-4 pb-4 sm:max-h-[38dvh] sm:overflow-y-auto sm:px-5">
      <dl className="space-y-2 text-xs">
        <DetailRow icon={<CircleDot />} label="Status"><TaskStatusSelect task={task} disabled={busy} onBusyChange={setBusy} onSetCompleted={onSetCompleted} onSetProgress={onSetProgress} /></DetailRow>
        <DetailRow icon={<Flag />} label="Priority"><TaskPill tone={task.priority === "urgent" ? "overdue" : task.priority === "low" ? "completed" : "progress"}><PriorityLabel value={task.priority} /></TaskPill></DetailRow>
        <DetailRow icon={<Layers />} label="Domain"><span className="inline-flex min-w-0 max-w-full items-center gap-1.5">{task.domain ? <DomainLabel {...task.domain} /> : "Uncategorized"}</span></DetailRow>
        <DetailRow icon={<CalendarDays />} label="Schedule">{task.schedule.type === "flexible" ? task.schedule.dueDate ? `Due ${task.schedule.dueDate}` : "Flexible · no due date" : scheduleText}</DetailRow>
      </dl>
      <div className="sm:hidden"><DetailExtra model={model} /></div>
      <details className="group hidden rounded-lg border border-border px-3 py-1 sm:block">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-2 text-xs font-medium">More details<ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" /></summary>
        <div className="pb-2 pt-1"><DetailExtra model={model} /></div>
      </details>
      <div className="rounded-lg bg-muted/30 p-3">
        <p className="mb-1 text-xs font-medium">Description</p>
        {task.description ? <DescriptionPreview text={task.description} /> : <p className="text-xs text-muted-foreground">No description added.</p>}
      </div>
    </div>
  );
}

/**
 * TEMPO-007-F08 — DetailExtra
 * Purpose: Formats created time, estimate, progress and recurrence metadata.
 * Used by: DetailSummary. Trigger: Mobile summary or desktop More details renders.
 */
function DetailExtra({ model }: { model: Model }) {
  const { task, progress } = model;
  const rule = task.recurrence;
  return (
    <dl className="space-y-2 text-xs">
      <DetailRow icon={<CalendarDays />} label="Created time"><time dateTime={new Date(task._creationTime).toISOString()}>{taskTimestamp(task._creationTime, task.timezone)}</time></DetailRow>
      <DetailRow icon={<Activity />} label="Progress"><div className="flex max-w-64 items-center gap-2"><progress aria-label="Task progress" value={progress} max={100} className="h-1.5 min-w-0 flex-1 appearance-none overflow-hidden rounded-full bg-muted [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary" /><span className="tabular-nums">{progress}%</span></div></DetailRow>
      <DetailRow icon={<Clock3 />} label="Estimate">{task.estimatedMinutes ? formatMinutes(task.estimatedMinutes) : "Not set"}</DetailRow>
      {rule && <>
        <DetailRow icon={<Repeat2 />} label="Repeat">{rule.frequency === "weekdays" ? "Monday–Friday" : rule.weekdays?.length ? rule.weekdays.map(day => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(", ") : `Every ${rule.interval} ${rule.unit}${rule.interval > 1 ? "s" : ""}`}</DetailRow>
        <DetailRow icon={<CalendarDays />} label="Repeat ends">{rule.end.type === "date" ? rule.end.date : rule.end.type === "count" ? `${rule.end.count} sessions (including first)` : "No end date"}</DetailRow>
      </>}
    </dl>
  );
}
