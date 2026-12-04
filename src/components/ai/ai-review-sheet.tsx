/** TEMPO-009 Phase 5 - Reuses the shared task form; explicit final button is the only AI-assisted save action. */
import { CreateTaskSheet } from "@/components/tasks/create-task-sheet";
import type { Props as TaskFormProps, TaskFormBaseline } from "@/components/tasks/task-form-types";
import type { useAiReview } from "./hooks/use-ai-review";
import { previewFields } from "./ai-proposal-preview";

export type AiReviewDomains = Pick<TaskFormProps, "domains" | "hasMoreDomains" | "loadingMoreDomains" | "onLoadMoreDomains">;

/** TEMPO-009-F84 - Session's inspected proposal prefills editable fields while original values stay the validation baseline. */
export function AiReviewSheet({ model, ...domains }: { model: ReturnType<typeof useAiReview> } & AiReviewDomains) {
  if (!model.session) return null;
  const { review } = model.session;
  const original = review.originalValues;
  const baseline: TaskFormBaseline | undefined = review.kind === "edit" && original ? {
    ...original, subtasks: original.subtasks.map((step, index) => ({ ...step, id: review.expectedStepIds[index] })),
  } : undefined;
  return <CreateTaskSheet key={review.proposalId} open onOpenChange={open => { if (!open) model.closeReview(); }}
    {...domains} initialDomainLabel={review.domainLabel} initialValues={review.values} editingTask={baseline}
    initialStepKeys={review.stepKeys} initialEditScope={review.editScope} lockEditScope requireExplicitSubmit
    heading={review.kind === "create" ? "Edit task draft" : "Edit proposed changes"}
    descriptionText="Review and adjust these values. The task is saved only when you explicitly confirm below."
    submitLabel={review.kind === "create" ? "Create task" : "Apply changes"}
    canSubmit={model.canSave} onCreate={model.save}
    reviewNotice={<div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs leading-5">
      <p className="font-medium">{review.kind === "edit" ? `Editing: ${original?.title ?? review.values.title}` : "New task - not saved yet"}</p>
      {review.kind === "edit" && <><p>Scope: {review.editScope === "future" ? "This and future occurrences" : "This occurrence"}. Saving rechecks the original task and subtasks.</p>
        <details><summary className="cursor-pointer font-medium">Original values before these changes</summary>
          <dl className="mt-2 space-y-1">{(original ? previewFields(original, review.originalDomainLabel ?? "Uncategorized") : []).map(([key, label, value]) => <div key={key}><dt className="text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{value}</dd></div>)}</dl>
        </details></>}
      <p>Draft expires {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: review.values.timezone }).format(review.expiresAt)} ({review.values.timezone}). No AI call is needed to save.</p>
    </div>} />;
}
