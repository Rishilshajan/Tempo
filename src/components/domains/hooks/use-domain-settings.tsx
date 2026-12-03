/** TEMPO-008 — Domain ordering state and persistence; domain CRUD stays TEMPO-006. Code map: code-map.md. */
"use client";
import { useRef, useState } from "react";
import { KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { toast } from "sonner";
import type { DomainSummary } from "../domain-appearance";
import type { Id } from "../../../../convex/_generated/dataModel";

/** TEMPO-008-F06 — DomainSettings uses this model; drag/keyboard drops or Retry persist the complete order. */
export function useDomainSettings({ domains, loading, hasMore, onReorder }: {
  domains: DomainSummary[] | undefined;
  loading: boolean;
  hasMore?: boolean;
  onReorder?: (ids: Id<"domains">[]) => Promise<void>;
}) {
  const [pending, setPending] = useState<DomainSummary[] | null>(null);
  const [status, setStatus] = useState<"saved" | "saving" | "error">("saved");
  const saving = useRef(false);
  const failed = useRef<DomainSummary[] | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const rows = pending ?? domains ?? [];
  const busy = status === "saving";
  /** TEMPO-008-F07 — Called by move/retry; keeps failure visible and releases optimistic order on completion. */
  async function persist(ordered: DomainSummary[]) {
    if (saving.current || !onReorder || loading || hasMore) return;
    saving.current = true; setPending(ordered); setStatus("saving");
    try { await onReorder(ordered.map(domain => domain._id)); failed.current = null; setStatus("saved"); }
    catch { failed.current = ordered; setStatus("error"); toast.error("Couldn't save the domain order. Please try again."); }
    finally { saving.current = false; setPending(null); }
  }
  /** TEMPO-008-F08 — Resolves valid drop neighbors before delegating the optimistic reorder. */
  async function move({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id || saving.current) return;
    const from = rows.findIndex(domain => domain._id === active.id), to = rows.findIndex(domain => domain._id === over.id);
    if (from >= 0 && to >= 0) await persist(arrayMove(rows, from, to));
  }
  /** TEMPO-008-F09 — Retry button resubmits the failed order without requiring another drag. */
  async function retry() { if (failed.current) await persist(failed.current); }
  return { rows, busy, status, sensors, move, retry };
}
