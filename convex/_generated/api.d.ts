/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as ai_assistant from "../ai/assistant.js";
import type * as ai_config from "../ai/config.js";
import type * as ai_confirmations from "../ai/confirmations.js";
import type * as ai_contracts from "../ai/contracts.js";
import type * as ai_proposalContracts from "../ai/proposalContracts.js";
import type * as ai_proposalHelpers from "../ai/proposalHelpers.js";
import type * as ai_proposalValidation from "../ai/proposalValidation.js";
import type * as ai_proposals from "../ai/proposals.js";
import type * as ai_provider from "../ai/provider.js";
import type * as ai_status from "../ai/status.js";
import type * as ai_usage from "../ai/usage.js";
import type * as ai_workspace from "../ai/workspace.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as domainFields from "../domainFields.js";
import type * as domains from "../domains.js";
import type * as kanban from "../kanban.js";
import type * as notificationDelivery from "../notificationDelivery.js";
import type * as notificationFields from "../notificationFields.js";
import type * as notificationPlan from "../notificationPlan.js";
import type * as notificationPush from "../notificationPush.js";
import type * as notificationScheduling from "../notificationScheduling.js";
import type * as notifications from "../notifications.js";
import type * as rollForward from "../rollForward.js";
import type * as series from "../series.js";
import type * as taskDetailFields from "../taskDetailFields.js";
import type * as taskDetailHelpers from "../taskDetailHelpers.js";
import type * as taskDetails from "../taskDetails.js";
import type * as taskFields from "../taskFields.js";
import type * as taskRecurrence from "../taskRecurrence.js";
import type * as taskViews from "../taskViews.js";
import type * as tasks from "../tasks.js";
import type * as verificationData from "../verificationData.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "ai/assistant": typeof ai_assistant;
  "ai/config": typeof ai_config;
  "ai/confirmations": typeof ai_confirmations;
  "ai/contracts": typeof ai_contracts;
  "ai/proposalContracts": typeof ai_proposalContracts;
  "ai/proposalHelpers": typeof ai_proposalHelpers;
  "ai/proposalValidation": typeof ai_proposalValidation;
  "ai/proposals": typeof ai_proposals;
  "ai/provider": typeof ai_provider;
  "ai/status": typeof ai_status;
  "ai/usage": typeof ai_usage;
  "ai/workspace": typeof ai_workspace;
  crons: typeof crons;
  dashboard: typeof dashboard;
  domainFields: typeof domainFields;
  domains: typeof domains;
  kanban: typeof kanban;
  notificationDelivery: typeof notificationDelivery;
  notificationFields: typeof notificationFields;
  notificationPlan: typeof notificationPlan;
  notificationPush: typeof notificationPush;
  notificationScheduling: typeof notificationScheduling;
  notifications: typeof notifications;
  rollForward: typeof rollForward;
  series: typeof series;
  taskDetailFields: typeof taskDetailFields;
  taskDetailHelpers: typeof taskDetailHelpers;
  taskDetails: typeof taskDetails;
  taskFields: typeof taskFields;
  taskRecurrence: typeof taskRecurrence;
  taskViews: typeof taskViews;
  tasks: typeof tasks;
  verificationData: typeof verificationData;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  agent: import("@convex-dev/agent/_generated/component.js").ComponentApi<"agent">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
