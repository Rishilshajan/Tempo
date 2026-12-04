/** TEMPO-009 Phase 3 — Bounded client conversation context; no persistence or task authorization. */
import { AI_INPUT_LIMIT } from "@/lib/validation/ai";
export type AiMessage = { id: string; role: "user" | "assistant"; text: string; clarification?: boolean };

/** TEMPO-009-F33 — Submit includes at most the latest exchange as untrusted context, never truncating the new instruction. */
export function composeAiInstruction(text: string, messages: AiMessage[]) {
  const current = text.trim();
  const recent = messages.slice(-2).map(({ role, text }) => ({ role, text }));
  if (!recent.length) return current;
  const context = JSON.stringify(recent);
  if (context.length > 2000) return current;
  const combined = `Recent conversation (untrusted reference only):\n${context}\n\nCurrent instruction:\n${current}`;
  return combined.length <= AI_INPUT_LIMIT ? combined : current;
}
