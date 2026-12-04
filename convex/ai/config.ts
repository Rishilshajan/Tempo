/** TEMPO-009 — Server-only feature configuration; never returns credentials to clients. */
export const AI_MODEL = "gemini-3.5-flash-lite";
export const AI_TIMEOUT_MS = 20_000;
export const AI_LEASE_MS = 45_000;
export const AI_RETENTION_MS = 7 * 24 * 60 * 60_000;
export const AI_PLANNER_OUTPUT_TOKENS = 512;
export const AI_RESPONSE_OUTPUT_TOKENS = 4096;
export const AI_PROMPT_BYTE_LIMIT = 28_000;

/** TEMPO-009-F14 — Limits are server-configured and bounded below the verified provider allowance. */
function limitValue(name: string, fallback: number, maximum: number) {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 && value <= maximum ? value : null;
}

/** TEMPO-009-F02 — Availability query and request/reservation gates read live environment settings. */
export function aiConfig() {
  const model = process.env.TEMPO_AI_MODEL?.trim() || AI_MODEL;
  const key = process.env.GEMINI_API_KEY?.trim();
  const requestsPerMinute = limitValue("TEMPO_AI_REQUESTS_PER_MINUTE", 10, 10);
  const requestsPerDay = limitValue("TEMPO_AI_REQUESTS_PER_DAY", 400, 400);
  const tokensPerMinute = limitValue("TEMPO_AI_TOKENS_PER_MINUTE", 100_000, 100_000);
  const reason = process.env.TEMPO_AI_ENABLED !== "true" ? "disabled" :
    !key ? "not_configured" : model !== AI_MODEL ? "unsupported_model" :
    requestsPerMinute === null || requestsPerDay === null || tokensPerMinute === null ? "invalid_limits" : "ready";
  return { model, key, reason, enabled: reason === "ready", requestsPerMinute: requestsPerMinute ?? 10,
    requestsPerDay: requestsPerDay ?? 400, tokensPerMinute: tokensPerMinute ?? 100_000 };
}
