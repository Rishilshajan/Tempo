/** TEMPO-009 Phase 3 — Session identity and authenticated open-only capability subscription. */
"use client";
import { useAuth } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { useEffect, useId } from "react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
export type AiAvailability = FunctionReturnType<typeof api.ai.status.availability>;

/** TEMPO-009-F34 — Sheet root keys all local state by Clerk user AND session, clearing account transitions synchronously. */
export function useAiIdentity() {
  const { userId, sessionId } = useAuth();
  const id = useId();
  return { userId, accountKey: `${userId ?? "signed-out"}:${sessionId ?? "loading"}`, inputId: `${id}-ai-input` };
}

/** TEMPO-009-F35 — Subscription child reports safe status; the boundary contains query errors without losing the draft. */
export function useAiAvailability(open: boolean, authenticated: boolean, onChange: (value: AiAvailability | undefined) => void) {
  const value = useQuery(api.ai.status.availability, open && authenticated ? {} : "skip");
  useEffect(() => { onChange(value); }, [value, onChange]);
}
