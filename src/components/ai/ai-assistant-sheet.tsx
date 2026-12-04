/** TEMPO-009 Phase 3 — Responsive assistant presentation; feature hooks own session/data/actions. Code map: code-map.md. */
"use client";
import { Component, type ReactNode } from "react";
import { AlertCircle, ArrowUp, LoaderCircle, X } from "lucide-react";
import { TempoAiIcon } from "@/components/brand/tempo-ai-icon";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { AI_INPUT_LIMIT } from "@/lib/validation/ai";
import { useAiAssistant } from "./hooks/use-ai-assistant";
import { useAiAvailability, useAiIdentity, type AiAvailability } from "./hooks/use-ai-availability";
import { AiProposalPreview } from "./ai-proposal-preview";
import type { Id } from "../../../convex/_generated/dataModel";
import { useAiReview } from "./hooks/use-ai-review";
import { AiReviewSheet, type AiReviewDomains } from "./ai-review-sheet";

/** TEMPO-009-F48 — Contains availability query errors without unmounting composer/transcript state. */
class AvailabilityBoundary extends Component<{ onFailure: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFailure(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** TEMPO-009-F49 — Only this child subscribes; the surrounding boundary preserves local input on server errors. */
function AvailabilitySubscription({ open, authenticated, onChange }: {
  open: boolean; authenticated: boolean; onChange: (value: AiAvailability | undefined) => void;
}) {
  useAiAvailability(open, authenticated, onChange);
  return null;
}

/** TEMPO-009-F50 — Sheet mounts a fresh session on identity changes; presentation never directly calls backend functions. */
function AssistantSession({ userId, inputId, open, onOpenChange, onOpenTask, ...domains }: { userId: string | null | undefined; inputId: string; open: boolean; onOpenChange: (open: boolean) => void; onOpenTask: (id: Id<"tasks">) => void } & AiReviewDomains) {
  const model = useAiAssistant(userId, inputId, open);
  const review = useAiReview(open, onOpenChange, model.markSaved);
  return <><Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent showCloseButton={false} initialFocus={() => document.getElementById(inputId)}
      className="!inset-y-0 !h-dvh !w-full !max-w-none gap-0 bg-card lg:!w-[520px] lg:!max-w-[calc(100vw-2rem)]">
      <SheetHeader className="relative shrink-0 border-b border-border px-5 py-4 pr-16">
        <SheetTitle className="flex items-center gap-2.5 text-base font-semibold"><TempoAiIcon className="size-5 text-primary" aria-hidden="true" />Tempo AI</SheetTitle>
        <SheetDescription className="sr-only">Ask about your workspace or prepare a task draft. Review and confirm before saving. Voice input is not connected yet.</SheetDescription>
        <SheetClose render={<Button variant="ghost" size="icon" className="absolute right-4 top-3 rounded-full" aria-label="Close Tempo AI" />}><X className="size-4" aria-hidden="true" /></SheetClose>
      </SheetHeader>
    <AvailabilityBoundary key={`${open}:${model.queryEpoch}`} onFailure={model.availabilityFailed}>
      <AvailabilitySubscription open={open} authenticated={model.isAuthenticated} onChange={model.setAvailability} />
    </AvailabilityBoundary>
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={model.resultRef} role="region" tabIndex={0} aria-label="AI conversation" className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5 [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary">
        {model.messages.length === 0 ? <div className="flex flex-1 flex-col items-center justify-center gap-3 px-3 py-10 text-center">
          <span className="mb-1 flex size-12 items-center justify-center rounded-2xl bg-secondary text-primary"><TempoAiIcon className="size-6" aria-hidden="true" /></span>
          <h3 className="text-xl font-semibold tracking-tight">How can I help?</h3>
          <p className="max-w-xs text-sm leading-6 text-muted-foreground">Ask about your tasks, or paste notes to prepare a task draft.</p>
        </div> : model.messages.map(message => <article key={message.id} aria-label={message.role === "user" ? "Your message" : "Tempo AI reply"}
          className={`shrink-0 ${message.role === "user" ? "flex justify-end pl-8" : "grid grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2"}`}>
          {message.role === "assistant" && <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-primary"><TempoAiIcon className="size-4" aria-hidden="true" /></span>}
          <div className={message.role === "user" ? "max-w-[90%] rounded-2xl rounded-br-md bg-muted px-4 py-2.5" : "min-w-0 flex-1 pt-0.5"}>
            <span className="sr-only">{message.role === "user" ? "You" : "Tempo AI"}</span>
            <p className="whitespace-pre-wrap text-sm leading-6">{message.role === "assistant" ? message.text.replace(/[—–]/g, "-") : message.text}</p>
            {message.references?.length ? <div className="mt-2 flex flex-wrap gap-2" aria-label="Related tasks">{message.references.map(reference => <Button key={reference.taskId} type="button" variant="outline" size="sm" className="h-auto min-h-8 max-w-full whitespace-normal text-left" onClick={() => { onOpenChange(false); onOpenTask(reference.taskId); }}>{reference.title}</Button>)}</div> : null}
            {message.discarded && <p className="mt-2 text-xs text-muted-foreground">Draft discarded. No task was saved.</p>}
          </div>
          {message.proposal && <div className="col-span-2 min-w-0"><AiProposalPreview proposal={message.proposal} active={model.activeProposalId === message.id} onDiscard={() => model.discardProposal(message.id)} onClarify={model.clarifyDraft} canReview={review.canSave && !model.busy} reviewing={review.loadingId !== null} saving={review.savingId === message.id} onSave={() => { if (message.proposal?.kind === "review") void review.saveDisplayed(message.id, message.proposal.review); }} onReview={() => { if (message.proposal?.kind === "review") void review.openReview(message.id, message.proposal.review); }} /></div>}
        </article>)}
        {model.busy && <div className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
          {model.waiting && <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          <span>{model.waiting ? model.workingPhrase : "Stopped waiting. The request may still finish and count toward usage."}</span>
        </div>}
      </div>
      <form onSubmit={event => void model.submit(event)} className="shrink-0 space-y-3 bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
        {review.error && <p role="alert" className="rounded-lg border border-border p-3 text-xs leading-5">{review.error}</p>}
        {model.connectionMessage && <div role="status" className="flex items-start justify-between gap-2 rounded-lg bg-muted p-3 text-xs leading-5 text-muted-foreground">
          <span>{model.connectionMessage}</span>{model.availability === null && <Button type="button" variant="outline" size="sm" onClick={model.reconnect}>Reconnect</Button>}
        </div>}
        {model.error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-border p-3 text-xs leading-5">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" /><div className="min-w-0 flex-1"><p>{model.error}</p>
            {model.canRetry && <Button type="button" className="mt-2" variant="outline" size="sm" onClick={() => void model.retryLast()}>Retry last request</Button>}
          </div>
        </div>}
        <div className="rounded-3xl border border-border bg-muted/40 p-2 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/10">
          <label htmlFor={inputId} className="sr-only">Message Tempo AI</label>
          <Textarea id={inputId} value={model.draft} onChange={event => model.updateDraft(event.target.value)} onPaste={model.markPasted}
            onKeyDown={model.onKeyDown} maxLength={AI_INPUT_LIMIT} rows={2} placeholder="Message Tempo AI…"
            aria-describedby={`${inputId}-hint`} className="max-h-36 min-h-16 resize-none overflow-y-auto !border-0 !bg-transparent px-3 py-2 text-base !shadow-none focus-visible:!ring-0" />
          <div className="flex items-center justify-end gap-2 px-1 pb-1 pt-2">
            <div className="flex items-center gap-3">
              {model.cooldown > 0 && <span className="text-[11px] text-muted-foreground">Wait {model.cooldown}s</span>}
              {model.draft.length >= 6000 && <span className="text-[11px] text-muted-foreground">{model.draft.length.toLocaleString()}/{AI_INPUT_LIMIT.toLocaleString()}</span>}
              <Button type="submit" size="icon" className="rounded-full" disabled={!model.canSend} aria-label="Send message to Tempo AI" title="Send message">
                {model.waiting ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ArrowUp className="size-4" aria-hidden="true" />}
              </Button>
            </div>
          </div>
        </div>
        <p id={`${inputId}-hint`} className="sr-only">Up to 8,000 characters. Enter to send. Shift and Enter for a new line. Conversations stay in this session.</p>
        <p className="text-center text-[11px] leading-4 text-muted-foreground">AI can make mistakes. Review and confirm before saving.</p>
      </form>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{model.announcement}</p>
    </div>
    </SheetContent>
  </Sheet><AiReviewSheet model={review} {...domains} /></>;
}

/** TEMPO-009-F51 — Header/mobile actions open the shared modal Sheet, preserving underlying workspace state. */
export function AiAssistantSheet({ open, onOpenChange, onOpenTask, ...domains }: { open: boolean; onOpenChange: (open: boolean) => void; onOpenTask: (id: Id<"tasks">) => void } & AiReviewDomains) {
  const identity = useAiIdentity();
  return <AssistantSession key={identity.accountKey} userId={identity.userId} inputId={identity.inputId} open={open} onOpenChange={onOpenChange} onOpenTask={onOpenTask} {...domains} />;
}
