/**
 * TEMPO-003 - DayFocus: existing view markup; no data subscriptions.
 * Code map: src/components/code-map.md.
 */
"use client";
import { TaskSelect } from "@/components/tasks/task-select";
import { Button } from "@/components/ui/button";
import { formatMinutes } from "@/lib/today-model";
import { ChevronDown, Target, X } from "lucide-react";
import type { useDayViewModel } from "./use-day-view-model";
/**
 * TEMPO-003-F20 - DayFocus
 * Purpose: Displays the shared collapsible focus selection and its actions.
 * Used by: See src/components/code-map.md for direct callers.
 * Trigger: The owning view renders or its associated interaction runs.
 */
export function DayFocus({
  model,
}: {
  model: ReturnType<typeof useDayViewModel>;
}) {
  const { day, focusSaving, onFocus, props, summary, focusExpanded, setFocusExpanded, activeFocus } = model;
  const focusValue = activeFocus ? activeFocus._id + (activeFocus.focusSubtask ? "::" + activeFocus.focusSubtask.id : "") : "none";
  const candidates = [...summary.active.flatMap(parent => parent.subtasks.filter(step => step.completedAt === undefined && (!(step.scheduledDate ?? step.dueDate) || (step.scheduledDate ?? step.dueDate) === day.date)).map(step => ({ id: step.id, title: step.title, parent }))), ...model.focusSteps].filter(step => model.domainFilter === "all" || (model.domainFilter === "uncategorized" ? !step.parent.domain : step.parent.domainId === model.domainFilter));
  const focusSteps = [...new Map(candidates.map(step => [step.parent._id + "::" + step.id, step])).values()];
  const focusTitle = activeFocus?.focusSubtask?.title ?? activeFocus?.title;
  const focusCompleted = activeFocus?.focusSubtask?.completed || activeFocus?.status === "completed";
  return (
    <details
      aria-labelledby="focus-heading"
      className="dashboard-focus rounded-xl border border-border bg-card p-4 sm:p-5"
      aria-busy={focusSaving}
      open={focusExpanded}
      onToggle={(event) => setFocusExpanded(event.currentTarget.open)}
    >
      <summary className="dashboard-focus-toggle flex cursor-pointer list-none items-center justify-between gap-2">
        <h2
          id="focus-heading"
          className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-primary"
        >
          <Target className="size-4" aria-hidden="true" />
          Main focus
        </h2>
        <ChevronDown
          className={
            "size-4 shrink-0 text-primary " +
            (focusExpanded ? "rotate-180" : "")
          }
          aria-hidden="true"
        />
        {!focusExpanded && (
          <span className="col-span-2 block truncate text-sm font-medium">
            {focusTitle ?? "Choose your main focus"}
          </span>
        )}
      </summary>
      <p
        className={
          "mt-2 break-words text-base font-semibold " +
          (activeFocus?.status === "completed" ? "text-muted-foreground" : "")
        }
      >
        {focusTitle ?? "What matters most today?"}
      </p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {activeFocus
          ? [
              activeFocus.focusSubtask ? activeFocus.title : null,
              activeFocus.domain?.name ?? "Uncategorized",
              activeFocus.estimatedMinutes
                ? formatMinutes(activeFocus.estimatedMinutes)
                : activeFocus.schedule.type === "fixed"
                  ? formatMinutes(
                      (activeFocus.schedule.endAt -
                        activeFocus.schedule.startAt) /
                        60000,
                    )
                  : null,
              focusCompleted ? "Completed" : null,
            ]
              .filter(Boolean)
              .join(" · ")
          : "Choose a task or subtask to give your attention to."}
      </p>
      <div className="dashboard-focus-actions mt-3 flex flex-wrap items-center justify-end gap-2">
        <div className="min-w-0 flex-1">
          <TaskSelect
            label={activeFocus ? "Change main focus" : "Choose main focus"}
            value={focusValue}
            onChange={(id) => {
              if (id !== focusValue) onFocus(id);
            }}
            disabled={
              day.date < day.today ||
              focusSaving ||
              (!summary.active.length && !focusSteps.length && !activeFocus)
            }
            options={[
              {
                value: "none",
                label: summary.active.length || focusSteps.length
                  ? "Choose a task or subtask"
                  : "No open work for this day",
              },
              ...(activeFocus && (focusCompleted || activeFocus.focusSubtask)
                ? [
                    {
                      value: focusValue,
                      label: focusTitle ?? "Saved focus",
                    },
                  ]
                : []),
              ...focusSteps.filter(step => step.parent._id + "::" + step.id !== focusValue).map(step => ({ value: step.parent._id + "::" + step.id, label: <span className="block min-w-0"><span className="block truncate">{step.title}</span><span className="block truncate text-xs text-muted-foreground">Subtask · {step.parent.title}</span></span> })),
              ...summary.active.map((task) => ({
                value: task._id,
                label: <span className="truncate">{task.title}</span>,
              })),
            ]}
          />
        </div>
        {activeFocus && (
          <>
            <Button
              className="min-h-10"
              onClick={() => props.onOpenTask(activeFocus)}
            >
              Open task
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-10"
              aria-label="Clear main focus"
              disabled={focusSaving || day.date < day.today}
              onClick={() => onFocus("none")}
            >
              <X aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
      {focusSaving && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          Saving focus…
        </p>
      )}
    </details>
  );
}
