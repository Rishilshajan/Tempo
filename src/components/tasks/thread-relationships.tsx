/**
 * TEMPO-007 — thread-relationships: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Id } from "../../../convex/_generated/dataModel";
import { CreateTaskSheet } from "./create-task-sheet";
import { useCreateLinkedTask } from "./hooks/use-create-linked-task";
import { useRelationshipPicker } from "./hooks/use-relationship-picker";
import type { TaskRecord } from "./task-list";
import { TaskSelect } from "./task-select";
/**
 * TEMPO-007-F18 — CreateLinkedTask
 * Purpose: Reuses task creation then links to the selected thread or creates a new thread; retries reuse request IDs.
 * Used by: DetailThreads. Trigger: Create linked task or New thread is chosen and submitted.
 */
export function CreateLinkedTask({
  task,
  onClose,
  onCreated,
  threadId,
}: {
  task: TaskRecord;
  onClose: () => void;
  onCreated: (id: Id<"threads">) => void;
  threadId?: Id<"threads">;
}) {
  const { domains, createLinkedTask } = useCreateLinkedTask({ task, onClose, onCreated, threadId });
  return (
    <CreateTaskSheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      domains={domains.results}
      initialDomainId={task.domainId}
      canSubmit
      hasMoreDomains={domains.status === "CanLoadMore"}
      loadingMoreDomains={domains.status === "LoadingMore"}
      onLoadMoreDomains={() => domains.loadMore(30)}
      onCreate={createLinkedTask}
    />
  );
}
/**
 * TEMPO-007-F19 — RelationshipPicker
 * Purpose: Searches loaded task/thread pages and persists owner-checked connections.
 * Used by: DetailThreads. Trigger: Link existing task or a picker selection is used.
 */
export function RelationshipPicker({
  mode,
  task,
  threadId,
  onClose,
}: {
  mode: "link" | "join" | "connect";
  task: TaskRecord;
  threadId?: Id<"threads">;
  onClose: () => void;
}) {
  const { search, setSearch, busy, source, filtered, choose } = useRelationshipPicker({ mode, task, threadId, onClose });
  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-card p-3"
      aria-label={
        mode === "join" ? "Join existing thread" : "Link existing task"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-medium">
          {mode === "join" ? "Join existing thread" : "Link existing task"}
        </h4>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
      <Input
        aria-label="Filter loaded items"
        placeholder={
          mode === "join" ? "Search threads…" : "Search task titles…"
        }
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        disabled={busy}
        className="min-h-8 text-xs"
      />
      <TaskSelect
        label={
          mode === "join" ? "Choose existing thread" : "Choose task to attach"
        }
        value="__choose__"
        onChange={(id) => {
          if (id) void choose(id as Id<"tasks"> | Id<"threads">);
        }}
        options={[
          {
            value: "__choose__",
            label: mode === "join" ? "Choose a thread…" : "Choose a task…",
            disabled: true,
          },
          ...filtered.map((row) => ({ value: row.id, label: row.title })),
        ]}
        disabled={busy || !filtered.length}
      />
      {!filtered.length && (
        <p className="text-xs text-muted-foreground">
          {source.status === "LoadingFirstPage"
            ? "Loading…"
            : "No matching results in the loaded items."}
        </p>
      )}
      {(source.status === "CanLoadMore" || source.status === "LoadingMore") && (
        <Button
          variant="ghost"
          className="w-full text-xs"
          disabled={busy || source.status === "LoadingMore"}
          onClick={() => source.loadMore(20)}
        >
          Load more
        </Button>
      )}
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          Linking…
        </p>
      )}
    </section>
  );
}
