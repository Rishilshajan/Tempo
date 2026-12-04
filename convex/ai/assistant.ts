/** TEMPO-009 — Authenticated Phase 1 API. No task queries or mutations are available to the model. */
"use node";
import { ConvexError, v, type Infer } from "convex/values";
import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";
import { parseAiRequest } from "../../src/lib/validation/ai";
import { aiConfig } from "./config";
import { resultValue } from "./contracts";
import { generateFoundationReply } from "./provider";
import type { Id } from "../_generated/dataModel";

type Failure = Extract<Infer<typeof resultValue>, { ok: false }>;
const messages: Record<Failure["code"], string> = {
  DISABLED: "Tempo AI is currently paused. Your regular tasks are still available.",
  NOT_CONFIGURED: "Tempo AI is not configured for this workspace yet.",
  INVALID_INPUT: "Enter an instruction of 1–8,000 characters and a valid request ID.",
  RATE_LIMITED: "The AI usage limit has been reached. Try again later.",
  BUSY: "Your previous AI request is still running.",
  DUPLICATE: "This request was already submitted. It has not been sent to AI again.",
  TIMEOUT: "The AI request timed out. Your tasks have not changed.",
  PROVIDER_UNAVAILABLE: "The AI provider is unavailable. Your tasks have not changed.",
  INVALID_RESPONSE: "AI returned an invalid response. Your tasks have not changed.",
};

/** TEMPO-009-F11 — Maps failures to a fixed public vocabulary, never raw provider bodies or URLs. */
export function safeFailure(error: unknown): Failure {
  if (error instanceof ConvexError && typeof error.data === "object" && error.data !== null && "code" in error.data) {
    const code = error.data.code;
    if (typeof code === "string" && Object.hasOwn(messages, code)) {
      const known = code as Failure["code"];
      const retry = "retryAfterMs" in error.data ? error.data.retryAfterMs : undefined;
      const cooldown = typeof retry === "number" && Number.isFinite(retry);
      const message = known === "RATE_LIMITED" ? cooldown ? "Please wait before sending another AI message." : "Your daily AI allowance has been reached. Try again after the daily reset." : messages[known];
      return { ok: false, code: known, message, ...(cooldown ? { retryAfterMs: Math.max(0, retry) } : {}) };
    }
  }
  const candidate = error as { name?: string; statusCode?: number } | null;
  const code = candidate?.name === "AbortError" || candidate?.name === "TimeoutError" ? "TIMEOUT" :
    candidate?.name === "ZodError" || candidate?.name === "AI_NoObjectGeneratedError" ? "INVALID_RESPONSE" :
    candidate?.statusCode === 429 ? "RATE_LIMITED" : "PROVIDER_UNAVAILABLE";
  return { ok: false, code, message: messages[code] };
}

/** TEMPO-009-F13 — Future text/paste/transcript UI uses one request path; Phase 1 smoke tests use synthetic content. */
export const request = action({
  args: { requestId: v.string(), text: v.string(), source: v.union(v.literal("typed"), v.literal("pasted"), v.literal("voice")), timezone: v.optional(v.string()) },
  returns: resultValue,
  handler: async (ctx, args): Promise<Infer<typeof resultValue>> => {
    if (!await ctx.auth.getUserIdentity()) throw new ConvexError("Sign in to use Tempo AI.");
    let input;
    try { input = parseAiRequest(args); }
    catch { return { ok: false, code: "INVALID_INPUT", message: messages.INVALID_INPUT }; }
    const config = aiConfig();
    if (!config.enabled || !config.key) {
      const code = config.reason === "disabled" ? "DISABLED" : "NOT_CONFIGURED";
      return { ok: false, code, message: messages[code] };
    }
    let id: Id<"aiRequests">;
    try { id = await ctx.runMutation(internal.ai.usage.reserve, { requestId: input.requestId }); }
    catch (error) {
      const failure = safeFailure(error);
      if (failure.code === "DUPLICATE") {
        try {
          const recovered = await ctx.runMutation(api.ai.proposals.recover, { requestId: input.requestId });
          if (recovered.state === "ready") return { ok: true, requestId: input.requestId, response: recovered.response };
          if (recovered.state === "pending") return { ok: false, code: "BUSY", message: "Your original request is still running. Retry shortly to check for its draft.", retryAfterMs: 5000 };
        } catch { /* Keep the safe duplicate result if recovery itself is unavailable. */ }
      }
      return failure;
    }
    try {
      // Recheck the switch immediately before external work.
      if (!aiConfig().enabled) throw new ConvexError({ code: "DISABLED" });
      const { response, inputTokens, outputTokens } = await generateFoundationReply(ctx, config.key, config.model, input.text, input);
      await ctx.runMutation(internal.ai.usage.finish, { id, status: "succeeded", inputTokens, outputTokens });
      return { ok: true, requestId: input.requestId, response };
    } catch (error) {
      const failure = safeFailure(error);
      // Diagnostics are fixed metadata only: never log provider message/body/URL or user input.
      const detail = error as { name?: string; statusCode?: number; cause?: { name?: string } } | null;
      console.warn("Tempo AI request failed", {
        code: failure.code,
        errorType: typeof detail?.name === "string" && /^[A-Za-z_]+$/.test(detail.name) ? detail.name.slice(0, 64) : "unknown",
        status: typeof detail?.statusCode === "number" ? detail.statusCode : null,
        causeType: typeof detail?.cause?.name === "string" && /^[A-Za-z_]+$/.test(detail.cause.name) ? detail.cause.name.slice(0, 64) : null,
      });
      await ctx.runMutation(internal.ai.usage.finish, { id, status: "failed", errorCode: failure.code });
      return failure;
    }
  },
});
