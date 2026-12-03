/**
 * TEMPO-007 — use-description-preview: state, subscriptions and validated actions for DescriptionPreview.
 * Code map: code-map.md. UI rendering stays in ../description-preview.tsx.
 */
"use client";
import { useEffect,useId,useRef,useState } from "react";

/**
 * TEMPO-007-F43 — useDescriptionPreview
 * Purpose: Owns DescriptionPreview's state and effects; reuses existing mutations and shared validation.
 * Used by: DescriptionPreview. Trigger: component mount, live query updates or its form/action events.
 */
export function useDescriptionPreview({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    /** TEMPO-007-F47 — measure: ResizeObserver callback; updates clipping after layout or content changes. */
    const measure = () =>
      setClipped(element.scrollHeight > element.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [expanded, text]);
  
  return { expanded, setExpanded, clipped, body, id };
}
