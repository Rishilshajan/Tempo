/**
 * TEMPO-007 — description-preview: task detail presentation and related actions.
 * Ownership: components/tasks; app routes only compose the workspace.
 * Code map: code-map.md. Named functions document caller, purpose and trigger below.
 */
"use client";
import { Markdown } from "@/components/ui/markdown";
import { useDescriptionPreview } from "./hooks/use-description-preview";

/**
 * TEMPO-007-F31 — DescriptionPreview
 * Purpose: Displays a readable collapsible text/Markdown preview.
 * Used by: DetailSummary; DetailNotes. Trigger: Description or note content renders.
 */
export function DescriptionPreview({ text }: { text: string }) {
  const { expanded, setExpanded, clipped, body, id } = useDescriptionPreview({ text });
  return (
    <div className="min-w-0">
      <div
        id={id}
        ref={body}
        className={expanded ? "" : "max-h-[3.75rem] overflow-hidden"}
      >
        <Markdown className="text-xs leading-5 text-muted-foreground">
          {text}
        </Markdown>
      </div>
      {(clipped || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          className="mt-1 min-h-8 text-xs font-medium text-primary hover:underline"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Read less" : "Read more…"}
        </button>
      )}
    </div>
  );
}
