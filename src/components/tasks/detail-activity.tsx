/**
 * TEMPO-007 — detail-activity: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Button } from "@/components/ui/button";
import { taskTimestamp } from "@/lib/task-datetime";
import { localDateKey } from "@/lib/validation/task";
import { Activity } from "lucide-react";
import { useDetailActivity } from "./hooks/use-detail-activity";
import type { TaskRecord } from "./task-list";

/**
 * TEMPO-007-F21 — DetailActivity
 * Purpose: Paginates activity, labels local days and renders compact roll-forward entries.
 * Used by: TaskDetailWorkspace Activity tab. Trigger: The tab opens or older events load.
 */
export function DetailActivity({ task }: { task: TaskRecord }) {
  const { results, status, loadMore } = useDetailActivity({ task });
  return (
    <div className="space-y-4">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <Activity className="size-4 text-primary" aria-hidden="true" />
        Activity
      </h3>
      {status === "LoadingFirstPage" && (
        <p role="status" className="text-xs text-muted-foreground">
          Loading activity…
        </p>
      )}
      <ol className="ml-1 border-l border-border pl-3">
        {results.map((event, index) => (
          <li key={event._id} className="relative mb-3">
            {(index === 0 || localDateKey(new Date(event.timestamp), task.timezone) !== localDateKey(new Date(results[index - 1].timestamp), task.timezone)) && <h4 className="mb-2 text-xs font-medium text-muted-foreground">{new Intl.DateTimeFormat("en-GB", { timeZone: task.timezone, day: "numeric", month: "short", year: "numeric" }).format(event.timestamp)}</h4>}
            <span
              className="absolute -left-[17px] top-4 size-2 rounded-full bg-primary/60 ring-2 ring-card"
              aria-hidden="true"
            />
            <article className={event.eventType === "rolled_forward" ? "space-y-1 rounded-lg bg-muted/30 px-3 py-2 text-xs" : "space-y-1 rounded-lg border border-border bg-card p-3"}>
              <time
                dateTime={new Date(event.timestamp).toISOString()}
                className="block text-xs text-muted-foreground"
              >
                {new Intl.DateTimeFormat("en-GB", { timeZone: task.timezone, hour: "2-digit", minute: "2-digit" }).format(event.timestamp)}
              </time>
              <p className="break-words text-sm leading-5 [overflow-wrap:anywhere]">
                {event.description}
              </p>
              {event.actorName && (
                <p className="text-[10px] text-muted-foreground">
                  {event.actorName}
                </p>
              )}
            </article>
          </li>
        ))}
      </ol>
      {status !== "LoadingFirstPage" && !results.length && (
        <article className="space-y-1 rounded-lg border border-border p-3">
          <time
            dateTime={new Date(task._creationTime).toISOString()}
            className="block text-xs text-muted-foreground"
          >
            {taskTimestamp(task._creationTime, task.timezone)}
          </time>
          <p className="text-sm">Task created</p>
        </article>
      )}
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <Button
          variant="outline"
          className="w-full"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(20)}
        >
          {status === "LoadingMore" ? "Loading…" : "Load older activity"}
        </Button>
      )}
    </div>
  );
}
