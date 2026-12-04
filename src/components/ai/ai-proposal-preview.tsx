/** TEMPO-009-F70 — Assistant replies render validated drafts only; no save or task mutation capability. */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AiProposalResult } from "./ai-message-model";

type Review = Extract<AiProposalResult, { kind: "review" }>["review"];
type Values = Review["values"];

/** TEMPO-009-F71 - Preview and final review format validated values in their timezone, never device timezone. */
export function previewFields(values: Values, domainLabel: string) {
  const date = (timestamp: number) => new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium", timeStyle: "short", timeZone: values.timezone,
  }).format(timestamp);
  const schedule = values.schedule.type === "fixed"
    ? `${date(values.schedule.startAt)} - ${date(values.schedule.endAt)}`
    : values.schedule.dueDate ? `Flexible · due ${values.schedule.dueDate}` : "Flexible · no due date";
  const recurrence = values.recurrence;
  const repeat = recurrence ? [
    `${recurrence.frequency} · every ${recurrence.interval} ${recurrence.unit}`,
    recurrence.weekdays?.length ? `Days: ${recurrence.weekdays.map(day => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(", ")}` : "",
    recurrence.monthlyMissing ? `Missing monthly date: ${recurrence.monthlyMissing === "last_day" ? "last day" : "skip"}` : "",
    recurrence.end.type === "never" ? "No end date" : recurrence.end.type === "count" ? `${recurrence.end.count} occurrences` : `Ends ${recurrence.end.date}`,
  ].filter(Boolean).join(" · ") : "Does not repeat";
  return [
    ["title", "Title", values.title], ["description", "Description", values.description || "None"],
    ["domainId", "Domain", domainLabel], ["priority", "Priority", values.priority.charAt(0).toUpperCase() + values.priority.slice(1)],
    ["schedule", "Schedule", schedule], ["timezone", "Time zone", values.timezone],
    ["estimatedMinutes", "Estimate", values.estimatedMinutes ? `${values.estimatedMinutes} min` : "None"],
    ["recurrence", "Repeat", repeat],
    ["multiDay", "Multiple days", values.multiDay ? "Yes" : "No"],
    ["allowOverlap", "Allow overlap", values.allowOverlap ? "Yes" : "No"],
    ["subtasks", "Subtasks", values.subtasks.length ? values.subtasks.map(step => `${step.title}${step.dueDate ? ` · due ${step.dueDate}` : ""}`).join("\n") : "None"],
  ];
}

/** TEMPO-009-F70 — Chat owns discard/clarify; this stateless component presents proposal and validation issues. */
export function AiProposalPreview({ proposal, discarded, active, onDiscard, onClarify, onReview, onSave, saving, reviewing, canReview = true }: {
  proposal: AiProposalResult; discarded?: boolean; active: boolean; onDiscard: () => void; onClarify: (text: string) => void;
  onReview: () => void; onSave: () => void; saving?: boolean; reviewing?: boolean; canReview?: boolean;
}) {
  if (discarded) return <p className="mt-3 text-xs text-muted-foreground">Draft dismissed. No task was saved.</p>;
  if (proposal.kind === "clarification") return <div className="mt-3 space-y-2 rounded-xl border border-border p-3">
    <p className="text-sm font-medium">A few details to clarify</p>
    <ul className="list-disc space-y-1 pl-4 text-sm">{proposal.issues.map((issue, index) => <li key={`${issue.path}-${index}`}>{issue.message}</li>)}</ul>
    {proposal.choices.length > 0 && <div className="flex flex-wrap gap-2">{proposal.choices.map(choice =>
      <Button key={`${choice.type}-${choice.id}`} disabled={!active} type="button" size="sm" variant="outline" onClick={() => onClarify(`Use the ${choice.type} named "${choice.label}" (reference: ${choice.id}).`)}>{choice.label}</Button>)}</div>}
  </div>;
  const { review } = proposal;
  const fields = previewFields(review.values, review.domainLabel);
  const before = review.originalValues ? previewFields(review.originalValues, review.originalDomainLabel ?? "Uncategorized") : [];
  const scope = review.editScope === "future" ? "This and future occurrences" : "This occurrence";
  return <section aria-label="Proposed task draft" className="mx-auto w-full min-w-0 space-y-3 rounded-xl border border-border bg-muted/20 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{review.kind === "edit" ? "Proposed task changes" : "Proposed task"}</h4><Badge variant="secondary">Draft - not saved</Badge></div>
    {review.kind === "edit" && <p className="text-xs text-muted-foreground">Applies to: {scope}. Changed values show before → after.</p>}
    <dl className="space-y-2.5 text-sm">{fields.map(([key, label, value]) => <div key={key} className="grid grid-cols-1 gap-0.5 min-[360px]:grid-cols-[7rem_minmax(0,1fr)] min-[360px]:gap-3">
      <dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 whitespace-pre-wrap">{review.changedFields.includes(key) && before.length > 0 && <><span className="text-muted-foreground">{before.find(([field]) => field === key)?.[2]} → </span></>}{value}</dd>
    </div>)}</dl>
    {review.kind === "edit" && <p className="text-xs text-muted-foreground">Changed fields: {review.changedFields.join(", ") || "None"}. Other values are preserved.</p>}
    <p className="text-xs leading-5 text-muted-foreground">Check these details, then choose {review.kind === "edit" ? "Apply changes" : "Create task"} to save immediately. Use Edit draft to adjust them. Expires {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: review.values.timezone }).format(review.expiresAt)} ({review.values.timezone}).</p>
    {!active && <p className="text-xs text-muted-foreground">Earlier draft. Continue with the latest draft below.</p>}
    <Button type="button" className="w-full" disabled={!active || reviewing || !canReview} onClick={onSave}>{saving ? "Saving…" : reviewing ? "Opening draft…" : review.kind === "edit" ? "Apply changes" : "Create task"}</Button>
    <Button type="button" className="w-full" variant="outline" disabled={!active || reviewing || !canReview} onClick={onReview}>Edit draft</Button>
    <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2"><Button type="button" variant="outline" disabled={!active || reviewing} onClick={() => onClarify(`Please revise this ${review.kind === "edit" ? "edit" : "task"} draft: `)}>Request changes</Button><Button type="button" variant="outline" disabled={reviewing} onClick={onDiscard}>Discard draft</Button></div>
  </section>;
}
