/** TEMPO-003-F43 — Collapsible daily subtask list; see the single code-map.md. */
"use client";
import { useState } from "react";
import { ChevronDown, ListChecks, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { TaskRecord } from "@/components/tasks/task-list";

export function DaySubtasks({ steps, onOpen, onFocus, focusSaving, focus, hasMore, loading, onLoadMore }: {
  steps: { id: string; title: string; parent: TaskRecord }[];
  onOpen: (task: TaskRecord) => void;
  onFocus: (value: string) => void;
  focusSaving: boolean;
  focus: (TaskRecord & { focusSubtask?: { id: string } }) | null;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
}) {
  const [expanded, setExpanded] = useState(true);
  return (
    <section className="dashboard-subtask-panel flex min-h-0 flex-col rounded-xl border border-border bg-card p-4" data-expanded={expanded} aria-labelledby="day-subtasks-heading">
      <button type="button" className="flex min-h-10 shrink-0 items-center justify-between gap-2 text-left" aria-expanded={expanded} aria-controls="day-subtask-content" onClick={() => setExpanded(!expanded)}>
        <h2 id="day-subtasks-heading" className="flex items-center gap-2 text-sm font-medium"><ListChecks aria-hidden="true" className="size-4 text-primary" />Subtasks for this day <span className="text-muted-foreground">({steps.length}{hasMore ? "+" : ""})</span></h2>
        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 text-muted-foreground ${expanded ? "rotate-180" : ""}`} />
      </button>
      <div id="day-subtask-content" hidden={!expanded} className="min-h-0 overflow-y-auto overscroll-contain">
        <p className="mb-2 text-xs text-muted-foreground">Across all domains · choose a step to focus on</p>
        {!steps.length && <p role="status" className="py-3 text-sm text-muted-foreground">{loading ? "Loading subtasks…" : "No subtasks scheduled or due on this day."}</p>}
        <ul className="divide-y divide-border">
          {steps.map(step => {
            const selected = focus?._id === step.parent._id && focus.focusSubtask?.id === step.id;
            return <li key={step.id} className="flex min-w-0 items-center gap-2 py-1">
              <Button variant="ghost" className="h-auto min-h-11 min-w-0 flex-1 flex-col items-start gap-0.5 whitespace-normal px-2 py-2 text-left" onClick={() => onOpen(step.parent)}><span className="break-words text-sm">{step.title}</span><span className="w-full truncate text-xs text-muted-foreground">{step.parent.title} · {step.parent.domain?.name ?? "Uncategorized"}</span></Button>
              <Button variant="ghost" size="icon" className="size-10 shrink-0" disabled={focusSaving} aria-label={`${selected ? "Clear" : "Set"} main focus: ${step.title}`} aria-pressed={selected} onClick={() => onFocus(selected ? "none" : step.parent._id + "::" + step.id)}><Target aria-hidden="true" className={selected ? "text-primary" : "text-muted-foreground"} /></Button>
            </li>;
          })}
        </ul>
        {hasMore && <Button variant="outline" size="sm" disabled={loading} className="mt-2" onClick={onLoadMore}>{loading ? "Loading…" : "Load more subtasks"}</Button>}
      </div>
    </section>
  );
}
