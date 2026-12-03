/** TEMPO-009 — Reactive capability query stays separate from Node-only provider actions. */
import { ConvexError, v } from "convex/values";
import { query } from "../_generated/server";
import { aiConfig } from "./config";

/** TEMPO-009-F12 — Future UI calls this authenticated query; no credentials or task data leave backend. */
export const availability = query({
  args: {}, returns: v.object({ enabled: v.boolean(), reason: v.string(), model: v.string(), reviewRequired: v.literal(true), taskToolsEnabled: v.literal(false) }),
  handler: async ctx => {
    if (!await ctx.auth.getUserIdentity()) throw new ConvexError("Sign in to use Tempo AI.");
    const config = aiConfig();
    return { enabled: config.enabled, reason: config.reason, model: config.model, reviewRequired: true as const, taskToolsEnabled: false as const };
  },
});
