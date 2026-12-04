/** TEMPO-009 Phase 5 - Explicit review and confirmation owner; never called automatically by chat generation. */
"use client";
import { useConvex, useMutation, useConvexAuth, useConvexConnectionState } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { CreateTaskValues } from "@/lib/validation/task";
import type { AiProposalResult } from "../ai-message-model";

export type AiReview = Extract<AiProposalResult, { kind: "review" }>["review"];
export type AiSaveResult = { taskId: Id<"tasks">; kind: "create" | "edit" };
type Session = { messageId: string; review: AiReview };

/** TEMPO-009-F79 - Review click checks receipt/fresh proposal; only an explicit card/form save invokes confirm. */
export function useAiReview(open: boolean, onOpenChange: (open: boolean) => void, onSaved: (messageId: string, result: AiSaveResult) => void) {
  const client = useConvex();
  const inspect = useMutation(api.ai.proposals.inspect);
  const confirm = useMutation(api.ai.confirmations.confirm);
  const { isAuthenticated } = useConvexAuth();
  const { isWebSocketConnected } = useConvexConnectionState();
  const [session, setSession] = useState<Session | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const openRef = useRef(open); openRef.current = open;
  const opening = useRef(false);
  const saving = useRef(false);
  const sequence = useRef(0);
  const request = useRef<{ payload: string; id: string } | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; sequence.current++; };
  }, []);
  useEffect(() => { if (!open) sequence.current++; }, [open]);

  /** TEMPO-009-F80 - Explicit card action loads current server review without approving or writing any task. */
  async function openReview(messageId: string, review: AiReview) {
    if (opening.current || saving.current) return;
    opening.current = true;
    const token = ++sequence.current;
    setLoadingId(messageId); setError(null);
    try {
      const receipt = await client.query(api.ai.confirmations.status, { proposalId: review.proposalId });
      if (!mounted.current || !openRef.current || token !== sequence.current) return;
      if (receipt) { onSaved(messageId, receipt); return; }
      const fresh = await inspect({ id: review.proposalId });
      if (!mounted.current || !openRef.current || token !== sequence.current) return;
      if (fresh.kind !== "review") { setError(fresh.issues.map(issue => issue.message).join(" ")); return; }
      if (fresh.review.kind === "edit" && (!fresh.review.originalValues || fresh.review.originalValues.subtasks.length !== fresh.review.expectedStepIds.length)) {
        setError("The original task details could not be verified. Prepare a new draft before saving."); return;
      }
      setSession({ messageId, review: fresh.review });
      onOpenChange(false);
    } catch (cause) {
      if (mounted.current && token === sequence.current) setError(cause instanceof ConvexError && typeof cause.data === "string" ? cause.data : "We could not open the review. Your draft is still here; try again.");
    } finally {
      opening.current = false;
      if (mounted.current) setLoadingId(null);
    }
  }

  /** TEMPO-009-F81 - Both explicit card and form saves share exact-value retry binding and server confirmation. */
  async function persist(current: Session, values: CreateTaskValues, stepKeys: string[]) {
    if (saving.current) throw new ConvexError("A save is already running. Please wait.");
    const normalized = { ...values, requestId: current.review.values.requestId };
    const scope = current.review.kind === "edit" ? current.review.editScope : undefined;
    const payload = JSON.stringify({ proposalId: current.review.proposalId, values: normalized, stepKeys, editScope: scope });
    if (request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() };
    saving.current = true;
    try {
      const result = await confirm({ proposalId: current.review.proposalId, requestId: request.current.id, confirmed: true,
        values: { ...normalized, domainId: normalized.domainId as Id<"domains"> | undefined }, stepKeys,
        ...(scope ? { editScope: scope } : {}) });
      if (mounted.current) onSaved(current.messageId, result);
      return result;
    } finally { saving.current = false; }
  }

  /** TEMPO-009-F86 - Create task/Apply changes explicitly approves the displayed card; no second form confirmation. */
  async function saveDisplayed(messageId: string, review: AiReview) {
    if (opening.current || saving.current || !isAuthenticated || !isWebSocketConnected) return;
    opening.current = true;
    const token = ++sequence.current;
    setLoadingId(messageId); setSavingId(messageId); setError(null);
    try {
      const receipt = await client.query(api.ai.confirmations.status, { proposalId: review.proposalId });
      if (!mounted.current || !openRef.current || token !== sequence.current) return;
      if (receipt) { onSaved(messageId, receipt); return; }
      // Submit precisely what was displayed; confirm rechecks ownership, snapshots, dates and expiry atomically.
      await persist({ messageId, review }, review.values, review.stepKeys);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof ConvexError && typeof cause.data === "string" ? cause.data : "The save could not be confirmed. Your draft is kept here. Try again to check the saved result.");
    } finally {
      opening.current = false;
      if (mounted.current) { setLoadingId(null); setSavingId(null); }
    }
  }

  /** TEMPO-009-F87 - Optional Edit draft form submits its explicitly edited values through the same save boundary. */
  async function save(values: CreateTaskValues, stepKeys: string[] = []) {
    if (!session) throw new ConvexError("Open the draft before saving.");
    return persist(session, values, stepKeys);
  }

  /** TEMPO-009-F82 - Shared form owns dirty/save dismissal guards; returning restores the existing chat session. */
  function closeReview() {
    if (saving.current) return;
    setSession(null); onOpenChange(true);
  }
  return { session, loadingId, savingId, error, openReview, saveDisplayed, save, closeReview, canSave: isAuthenticated && isWebSocketConnected };
}
