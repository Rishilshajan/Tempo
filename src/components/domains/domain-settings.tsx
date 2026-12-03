/** TEMPO-008 — Settings presentation; state/actions live in feature hooks. Shared UI/validation is reused. Code map: code-map.md. */
"use client";
import { DndContext, closestCenter } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useDomainSettings } from "./hooks/use-domain-settings";
import { useDomainRow } from "./hooks/use-domain-row";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  GripVertical,
  Pencil,
  Trash2,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DomainLabel, type DomainSummary } from "./domain-appearance";
import type { Id } from "../../../convex/_generated/dataModel";

type Props = {
  domains: DomainSummary[] | undefined;
  loading: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onReorder?: (ids: Id<"domains">[]) => Promise<void>;
  onCreate: () => void;
  onEdit: (domain: DomainSummary) => void;
  onDelete: (domain: DomainSummary) => void;
};
/**
 * TEMPO-008-F20 — DomainRow
 * Purpose: Separates drag availability from Edit/Delete availability and renders shared controls.
 * Used by: DomainSettings. Trigger: A domain row renders or its action runs.
 */
function DomainRow({
  domain,
  disabled,
  dragDisabled,
  onEdit,
  onDelete,
}: {
  domain: DomainSummary;
  disabled: boolean;
  dragDisabled: boolean;
  onEdit: Props["onEdit"];
  onDelete: Props["onDelete"];
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useDomainRow(domain._id, dragDisabled);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={
        "relative flex items-center gap-2 border-b border-border bg-card p-3 last:border-0 sm:gap-3 " +
        (isDragging ? "z-10 shadow-lg" : "")
      }
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        disabled={dragDisabled}
        aria-label={"Reorder " + domain.name}
        className="flex size-10 shrink-0 touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40"
      >
        <GripVertical size={17} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <DomainLabel {...domain} tonedIcon />
        </div>
        {domain.purpose && (
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {domain.purpose}
          </p>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="size-10"
        aria-label={"Edit " + domain.name}
        onClick={() => onEdit(domain)}
        disabled={disabled}
      >
        <Pencil size={15} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={"Delete " + domain.name}
        className="size-10 text-muted-foreground hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-400"
        onClick={() => onDelete(domain)}
        disabled={disabled}
      >
        <Trash2 size={15} />
      </Button>
    </li>
  );
}
/**
 * TEMPO-008-F21 — DomainSettings
 * Purpose: Composes the domain order model, status/retry feedback and create/edit/delete actions.
 * Used by: TodaySurface settings section. Trigger: Domain settings opens or an order changes.
 */
export function DomainSettings({
  domains,
  loading,
  hasMore,
  loadingMore,
  onLoadMore,
  onReorder,
  onCreate,
  onEdit,
  onDelete,
}: Props) {
  const { rows, busy, status, sensors, move, retry } = useDomainSettings({ domains, loading, hasMore, onReorder });
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Organize your domains across Tempo.
        </p>
      </header>
      <section
        aria-labelledby="domain-settings-heading"
        className="overflow-hidden rounded-xl border border-border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:p-5">
          <div>
            <h2
              id="domain-settings-heading"
              className="flex items-center gap-2 text-base font-semibold"
            >
              <Layers className="size-4 text-primary" />
              Domains{" "}
              <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium">
                {rows.length}
              </span>
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Drag to reorder. Changes save automatically everywhere.
            </p>
          </div>
          <Button onClick={onCreate} className="gap-2">
            Create domain
          </Button>
        </div>
        <div className="flex items-center justify-between gap-3 bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <span>
            Your domain order is shared across Tempo.
          </span>
          <span
            role="status"
            className={`inline-flex shrink-0 items-center gap-1 ${status === "error" ? "text-destructive" : "text-primary"}`}
          >
            {busy ? (
              "Saving…"
            ) : status === "error" ? (
              <>Not saved <Button variant="ghost" onClick={() => void retry()}>Retry</Button></>
            ) : (
              <>
                <Check size={14} />
                Saved
              </>
            )}
          </span>
        </div>
        {!domains || loading ? (
          <p
            role="status"
            className="p-8 text-center text-sm text-muted-foreground"
          >
            Loading domains…
          </p>
        ) : rows.length ? (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={move}
          >
            <SortableContext
              items={rows.map((d) => d._id)}
              strategy={verticalListSortingStrategy}
            >
              <ul aria-label="Domain order">
                {rows.map((domain) => (
                  <DomainRow
                    key={domain._id}
                    domain={domain}
                    disabled={busy || loading}
                    dragDisabled={busy || loading || !!hasMore || !onReorder}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        ) : (
          <div className="space-y-2 p-10 text-center">
            <Layers className="mx-auto size-7 text-primary" />
            <h3 className="text-sm font-medium">No domains yet</h3>
            <p className="text-xs text-muted-foreground">
              Create a domain to organize your tasks.
            </p>
          </div>
        )}
        {hasMore && <div className="border-t border-border p-4"><Button variant="outline" disabled={loadingMore} onClick={onLoadMore}>{loadingMore ? "Loading…" : "Load more domains"}</Button><p className="mt-2 text-xs text-muted-foreground">Load all domains to reorder them.</p></div>}
      </section>
    </div>
  );
}
