/** TEMPO-009 — Registers supported AI history and transactional quota components. */
import { defineApp } from "convex/server";
import agent from "@convex-dev/agent/convex.config";
import rateLimiter from "@convex-dev/rate-limiter/convex.config";
const app = defineApp();
app.use(agent);
app.use(rateLimiter);
export default app;
