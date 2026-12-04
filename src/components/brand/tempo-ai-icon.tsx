/** TEMPO-009-F53 — Shared assistant identity for workspace actions, navigation and chat. Code map: code-map.md. */
import { MessageCircleMore, type LucideProps } from "lucide-react";

/** Caller: Tempo AI entry points and sheet. Trigger: assistant branding renders. */
export function TempoAiIcon(props: LucideProps) {
  return <MessageCircleMore {...props} />;
}
