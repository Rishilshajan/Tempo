/** TEMPO-009 Phase 3 — Owner-session request lifecycle. No task mutations, storage, microphone or speech output. */
"use client";
import { useAction, useConvexAuth, useConvexConnectionState } from "convex/react";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { aiRequestSchema, AI_INPUT_LIMIT, type AiRequest } from "@/lib/validation/ai";
import { api } from "../../../../convex/_generated/api";
import { composeAiInstruction, type AiMessage } from "../ai-message-model";
import { AI_WORKING_PHRASES } from "../ai-working-phrases";
import type { AiAvailability } from "./use-ai-availability";

type Retry = { request: AiRequest; userText: string; mode: "same" | "new" };
const uncertain = "The response could not be confirmed after a connection interruption or timeout. Your instructions are kept here. Retry checks the same request ID and recovers a completed draft without generating it again. Your tasks have not changed.";

/** TEMPO-009-F36 — Sheet session owns draft/messages/actions; status child alone subscribes to availability. */
export function useAiAssistant(userId: string | null | undefined, inputId: string, open: boolean) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { isWebSocketConnected } = useConvexConnectionState();
  const requestAction = useAction(api.ai.assistant.request);
  const [availability, setAvailability] = useState<AiAvailability | null>();
  const [queryEpoch, setQueryEpoch] = useState(0);
  const [draft, setDraft] = useState("");
  const [source, setSource] = useState<"typed" | "pasted">("typed");
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [workingPhrase, setWorkingPhrase] = useState<string>(AI_WORKING_PHRASES[0]);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [retry, setRetry] = useState<Retry | null>(null);
  const [retryUntil, setRetryUntil] = useState(0);
  const [clock, setClock] = useState(0);
  const draftRef = useRef("");
  const mounted = useRef(true);
  const generation = useRef(0);
  const active = useRef<{ token: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current++; if (active.current) clearTimeout(active.current.timer); };
  }, []);
  useEffect(() => {
    if (!retryUntil) return;
    setClock(Date.now());
    const timer = setInterval(() => {
      const now = Date.now(); setClock(now);
      if (now >= retryUntil) setRetryUntil(0);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryUntil]);
  useEffect(() => {
    if (resultRef.current && open) resultRef.current.scrollTop = resultRef.current.scrollHeight;
  }, [messages, waiting, open]);


  const cooldown = Math.max(0, Math.ceil((retryUntil - clock) / 1000));
  const activeProposalId = messages.findLast(message => message.proposal || message.discarded || message.saved)?.id;
  const ready = Boolean(userId && isAuthenticated && isWebSocketConnected && availability?.enabled && availability.subject === userId);
  const connectionMessage = !userId || (!isAuthenticated && !isLoading) ? "Sign in to use Tempo AI." :
    !isWebSocketConnected ? "You’re offline. Your message is kept here until you reconnect." :
    availability === null ? "Tempo AI could not connect. Your message is kept here." :
    availability === undefined || availability.subject !== userId ? "Connecting Tempo AI to your account…" :
    !availability.enabled ? "Tempo AI is unavailable right now. Your regular task features still work." : null;

  /** TEMPO-009-F37 — Composer preserves edits while requests run; changing input clears only obsolete retry details. */
  function updateDraft(value: string) {
    draftRef.current = value; setDraft(value);
    setError(null); setRetry(null);
  }
  /** TEMPO-009-F38 — Paste classification is metadata only; pasted content cannot authorize writes. */
  function markPasted(event?: ClipboardEvent<HTMLTextAreaElement>) {
    if (event) {
      if (Array.from(event.clipboardData.items ?? []).some(item => item.kind === "file")) {
        event.preventDefault(); setRetry(null);
        setError("Image and file attachments are not supported yet. Paste text for now."); return;
      }
      const input = event.currentTarget;
      const selection = input.selectionEnd - input.selectionStart;
      if (input.value.length - selection + event.clipboardData.getData("text").length > AI_INPUT_LIMIT) {
        event.preventDefault(); setRetry(null);
        setError("That pasted message exceeds 8,000 characters. Shorten it and paste again. Your existing message is unchanged.");
        return;
      }
    }
    setSource("pasted");
  }
  /** TEMPO-009-F40 — Availability boundary reports failure while preserving the independent draft/message state. */
  const availabilityFailed = useCallback(() => setAvailability(null), []);
  /** TEMPO-009-F41 — Explicit reconnect remounts only the query boundary, never the conversation. */
  function reconnect() { setAvailability(undefined); setQueryEpoch(value => value + 1); }

  /** TEMPO-009-F42 — One in-flight request; stop/timeout/unmount invalidate late results without pretending to cancel Gemini. */
  async function dispatch(request: AiRequest, userText: string, append: boolean) {
    if (active.current || !ready || Date.now() < retryUntil) return;
    const token = ++generation.current;
    const timer = setTimeout(() => {
      if (!mounted.current || active.current?.token !== token) return;
      generation.current++; active.current = null;
      setBusy(false); setWaiting(false); setError(uncertain);
      setRetry({ request, userText, mode: "same" });
      setAnnouncement("");
    }, 45_000);
    active.current = { token, timer };
    setWorkingPhrase(AI_WORKING_PHRASES[Math.floor(Math.random() * AI_WORKING_PHRASES.length)]);
    setBusy(true); setWaiting(true); setError(null); setRetry(null);
    setAnnouncement("Tempo AI is processing your message.");
    if (append) setMessages(previous => [...previous, { id: request.requestId, role: "user" as const, text: userText }].slice(-20));
    try {
      const result = await requestAction(request);
      if (!mounted.current || generation.current !== token) return;
      if (!result.ok) {
        const message = result.code === "DUPLICATE" ? "No completed draft is available for this request. You can send a new message if needed." :
          result.code === "RATE_LIMITED" && result.retryAfterMs ? "Please wait before sending another message. Your input is kept here; use Send or Retry when the countdown ends." : result.message;
        setError(message); setAnnouncement("");
        setRetry(result.code === "DUPLICATE" ? null : { request, userText, mode: result.retryAfterMs ? "same" : "new" });
        if (result.retryAfterMs && Number.isFinite(result.retryAfterMs)) {
          const now = Date.now(); setClock(now); setRetryUntil(now + Math.min(86_400_000, Math.max(0, result.retryAfterMs)));
        }
        return;
      }
      setMessages(previous => [...previous, { id: `${request.requestId}-reply`, role: "assistant" as const, text: result.response.message, clarification: result.response.kind === "clarification", proposal: result.response.proposal, references: result.response.references }].slice(-20));
      setAnnouncement(`Tempo AI: ${result.response.message}`);
      if (draftRef.current === userText) { draftRef.current = ""; setDraft(""); setSource("typed"); }
    } catch {
      if (!mounted.current || generation.current !== token) return;
      setError(uncertain); setRetry({ request, userText, mode: "same" });
      setAnnouncement("");
    } finally {
      clearTimeout(timer);
      if (active.current?.token === token) {
        active.current = null;
        if (mounted.current) { setBusy(false); setWaiting(false); }
      }
    }
  }

  /** TEMPO-009-F43 — Form/Enter validates the shared contract before creating an explicit new request. */
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (active.current || !ready || Date.now() < retryUntil) return;
    const text = draftRef.current;
    if (retry?.mode === "same" && retry.userText === text) {
      await dispatch(retry.request, text, false);
      return;
    }
    const parsed = aiRequestSchema.safeParse({ requestId: crypto.randomUUID(), text: composeAiInstruction(text, messages), source, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (!text.trim() || text.length > AI_INPUT_LIMIT || !parsed.success) { setError("Enter a message of 1-8,000 characters."); return; }
    await dispatch(parsed.data, text, true);
  }
  /** TEMPO-009-F44 — Only an explicit retry resends; uncertain transport retries reuse UUID to prevent duplicate generation. */
  async function retryLast() {
    if (!retry || draftRef.current !== retry.userText) return;
    await dispatch({ ...retry.request, requestId: retry.mode === "same" ? retry.request.requestId : crypto.randomUUID() }, retry.userText, false);
  }
  /** TEMPO-009-F72 — Draft-card discard removes local proposal context only; temporary server drafts expire automatically. */
  function discardProposal(id: string) {
    setMessages(previous => previous.map(message => message.id === id ? { ...message, proposal: undefined, discarded: true } : message));
    setAnnouncement("Draft discarded. No task was saved.");
  }
  /** TEMPO-009-F73 — Clarification/revision controls prefill editable input without auto-submitting or approving. */
  function clarifyDraft(text: string) {
    updateDraft(text); setSource("typed");
    document.getElementById(inputId)?.focus();
  }
  /** TEMPO-009-F83 - Confirmed server receipt replaces draft actions with success and an existing task-details link. */
  function markSaved(messageId: string, result: { taskId: import("../../../../convex/_generated/dataModel").Id<"tasks">; kind: "create" | "edit" }) {
    const text = result.kind === "create" ? "Task created successfully." : "Task changes saved successfully.";
    setMessages(previous => previous.map(message => message.id === messageId ? {
      ...message, text, proposal: undefined, discarded: false, saved: result,
      references: [{ taskId: result.taskId, title: "Open task" }],
    } : message));
    setAnnouncement(text);
  }
  /** TEMPO-009-F45 — Stop waiting hides late output but keeps the in-flight lock until completion/timeout. */
  function stopWaiting() {
    if (!active.current) return;
    generation.current++; setWaiting(false);
    setAnnouncement("Stopped waiting. The request may still finish and count toward your allowance.");
  }
  /** TEMPO-009-F47 — Enter sends; Shift+Enter keeps a newline, including Ctrl+Shift+Enter. IME confirmation never sends. */
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.shiftKey || event.altKey) return;
    event.preventDefault();
    void submit();
  }

  return { availability, setAvailability, availabilityFailed, queryEpoch, reconnect, isAuthenticated,
    inputId, draft, updateDraft, markPasted, workingPhrase, messages, resultRef, busy, waiting, ready, connectionMessage,
    error, announcement, cooldown, submit, retryLast, canRetry: !!retry && retry.userText === draft && !busy && ready && cooldown === 0,
    markSaved, activeProposalId, discardProposal, clarifyDraft, stopWaiting, onKeyDown, canSend: ready && !busy && cooldown === 0 && !!draft.trim() && draft.length <= AI_INPUT_LIMIT };
}
