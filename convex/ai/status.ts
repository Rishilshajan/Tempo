/** TEMPO-009 — Reactive capability query stays separate from Node-only provider actions. */
import { ConvexError, v } from "convex/values";
import { query } from "../_generated/server";
import { aiConfig } from "./config";

/** TEMPO-009-F12 — Future UI calls this authenticated query; no credentials or task data leave backend. */
export const availability = query({
  args: {}, returns: v.object({ enabled: v.boolean(), reason: v.string(), model: v.string(), subject: v.string(), reviewRequired: v.literal(true), taskToolsEnabled: v.literal(false) }),
  handler: async ctx => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Sign in to use Tempo AI.");
    const config = aiConfig();
    return { enabled: config.enabled, reason: config.reason, model: config.model, subject: identity.subject, reviewRequired: true as const, taskToolsEnabled: false as const };
  },
});
