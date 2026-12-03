/** TEMPO-008 — Sortable row lifecycle; rendering stays in DomainRow. Code map: code-map.md. */
"use client";
import { useSortable } from "@dnd-kit/sortable";

/** TEMPO-008-F10 — DomainRow registers its drag target; only ordering constraints disable dragging. */
export function useDomainRow(id: string, disabled: boolean) {
  return useSortable({ id, disabled });
}
