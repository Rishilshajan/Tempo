/** TEMPO-009 Phase 2 — Bounded owner-scoped resolution and immutable review fingerprints. */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { ConvexError, type Infer } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import type { AiProposal } from "../../src/lib/validation/ai-proposal";
import { subtaskSnapshot } from "../taskDetailHelpers";
import { proposalResult } from "./proposalContracts";

type Clarification = Extract<Infer<typeof proposalResult>, { kind: "clarification" }>;
type Context = Pick<QueryCtx, "db" | "auth">;
export const PROPOSAL_TTL_MS = 15 * 60_000;

/** TEMPO-009-F17 — Prepare/inspect derive ownership from auth, never proposal content. */
export async function proposalOwner(ctx: Context) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new ConvexError("Sign in to review AI proposals.");
  return identity.tokenIdentifier;
}

/** TEMPO-009-F18 — Stable serialization makes object-key order irrelevant to retry/staleness checks. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter(key => object[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** TEMPO-009-F19 — Preparation and review compare SHA-256 digests; inputs are never trusted as digests. */
export function fingerprint(value: unknown) {
  return bytesToHex(sha256(new TextEncoder().encode(canonical(value))));
}

/** TEMPO-009-F20 — Resolution/validation returns actionable, owner-only choices without performing changes. */
export function clarify(path: string, message: string, choices: Clarification["choices"] = []): Clarification {
  return { kind: "clarification", issues: [{ path, message }], choices };
}

/** TEMPO-009-F21 — Exact title resolution never picks one of several tasks or scans the workspace. */
export async function resolveTask(ctx: Context, ownerId: string, selector: Extract<AiProposal, { kind: "edit" }>["target"]) {
  if (selector.by === "id") {
    const id = ctx.db.normalizeId("tasks", selector.value);
    const task = id ? await ctx.db.get(id) : null;
    return task?.ownerId === ownerId && !task.recurrenceCancelled ? task : null;
  }
  const rows = await ctx.db.query("tasks").withIndex("by_ownerId_and_title", q => q.eq("ownerId", ownerId).eq("title", selector.value)).take(3);
  const available = rows.filter(task => !task.recurrenceCancelled);
  if (available.length === 1 && rows.length < 3) return available[0];
  return clarify("target", "Select the exact task to edit; its title is missing or ambiguous.", available.map(task => ({ type: "task", id: task._id, label: task.title })));
}

/** TEMPO-009-F22 — Category names resolve only among <=50 owned domains; larger/ambiguous sets require explicit IDs. */
export async function resolveDomain(ctx: Context, ownerId: string, selector: Extract<AiProposal, { kind: "create" }>["domain"]) {
  if (!selector || selector.by === "uncategorized") return null;
  if (selector.by === "id") {
    const id = ctx.db.normalizeId("domains", selector.value);
    const domain = id ? await ctx.db.get(id) : null;
    return domain?.ownerId === ownerId ? domain : clarify("domain", "Choose an available domain.");
  }
  const rows = await ctx.db.query("domains").withIndex("by_ownerId", q => q.eq("ownerId", ownerId)).take(51);
  if (rows.length > 50) return clarify("domain", "Select a domain by ID from the domain picker.");
  const normalize = (text: string) => text.normalize("NFKC").trim().toLowerCase();
  const matches = rows.filter(domain => normalize(domain.name) === normalize(selector.value));
  if (matches.length === 1) return matches[0];
  return clarify("domain", "Choose an existing domain or explicitly select Uncategorized.", matches.map(domain => ({ type: "domain", id: domain._id, label: domain.name })));
}

/** TEMPO-009-F23 — Capture/recheck includes normalized subtasks and managed series for future-scope edits. */
export async function taskSnapshot(ctx: Context, task: Doc<"tasks">, scope: "this" | "future") {
  const steps = await subtaskSnapshot(ctx, task);
  if (steps.length > 30) throw new ConvexError("Open the task editor to review its subtasks.");
  const series = scope === "future" && task.seriesId ? await ctx.db.get(task.seriesId) : null;
  if (scope === "future" && task.seriesId && (!series || series.ownerId !== task.ownerId)) throw new ConvexError("This task is unavailable.");
  return { steps, baseline: fingerprint({ task, steps, series }) };
}
