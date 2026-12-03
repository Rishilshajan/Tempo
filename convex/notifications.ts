import { makeFunctionReference } from "convex/server";
import { ConvexError, v, type Infer } from "convex/values";
import { query, mutation, internalMutation, internalQuery, type QueryCtx, type MutationCtx } from "./_generated/server";
import { domainColor, domainIcon } from "./domainFields";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { DEFAULT_NOTIFICATION_PREFERENCES, notificationPreferences, pushPlatform } from "./notificationFields";
import { shiftDate, zonedTimestamp } from "../src/lib/validation/recurrence";
import { addReminder, localTime, quietSettings, type Reminder } from "./notificationDelivery";
import { backgroundJobsEnabled, syncOwnerNotifications } from "./notificationScheduling";
import { subtaskSnapshot } from "./taskDetailHelpers";
import { notificationPreferenceIssue } from "../src/lib/validation/notification-preferences";

const minute = 60_000;
const owner = async (ctx: QueryCtx) => (await ctx.auth.getUserIdentity())?.tokenIdentifier;
async function requireOwner(ctx: QueryCtx) {
  const id = await owner(ctx);
  if (!id) throw new ConvexError("Please sign in to manage notifications.");
  return id;
}
const account = (ctx: QueryCtx, ownerId: string) => ctx.db.query("notificationAccounts")
  .withIndex("by_owner", q => q.eq("ownerId", ownerId)).unique();
function validateZone(timezone: string) {
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
  catch { throw new ConvexError("Choose a valid timezone."); }
}
export const preferences = query({
  args: {}, returns: notificationPreferences,
  handler: async ctx => {
    const ownerId = await owner(ctx);
    return (ownerId && (await account(ctx, ownerId))?.preferences) || DEFAULT_NOTIFICATION_PREFERENCES;
  },
});
export const ensurePreferences = mutation({
  args: { timezone: v.string() }, returns: v.null(),
  handler: async (ctx, { timezone }) => {
    const ownerId = await requireOwner(ctx);
    validateZone(timezone);
    const existing = await account(ctx, ownerId);
    if (!existing) await ctx.db.insert("notificationAccounts", {
      ownerId, preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, timezone },
    });
    if (existing?.notificationScheduleVersion !== 1) await syncOwnerNotifications(ctx, ownerId);
    return null;
  },
});
export const savePreferences = mutation({
  args: { preferences: notificationPreferences }, returns: v.null(),
  handler: async (ctx, { preferences: value }) => {
    const ownerId = await requireOwner(ctx);
    const issue = notificationPreferenceIssue(value);
    if (issue) throw new ConvexError(issue);
    const row = await account(ctx, ownerId);
    if (row) await ctx.db.patch(row._id, { preferences: value });
    else await ctx.db.insert("notificationAccounts", { ownerId, preferences: value });
    await syncOwnerNotifications(ctx, ownerId);
    return null;
  },
});
const inboxItem = v.object({
  _id: v.id("notifications"), title: v.string(), body: v.string(), taskId: v.optional(v.id("tasks")),
  createdAt: v.number(), read: v.boolean(),
  domain: v.optional(v.object({ name: v.string(), color: domainColor, icon: domainIcon })), estimatedMinutes: v.optional(v.number()),
});
export const inbox = query({
  args: {}, returns: v.object({ items: v.array(inboxItem), unreadCount: v.number() }),
  handler: async ctx => {
    const ownerId = await owner(ctx);
    if (!ownerId) return { items: [], unreadCount: 0 };
    const row = await account(ctx, ownerId);
    const items = await ctx.db.query("notifications")
      .withIndex("by_owner_visible_created", q => q.eq("ownerId", ownerId).eq("visible", true).gt("createdAt", row?.clearedThrough ?? 0))
      .order("desc").take(50);
    const enriched = await Promise.all(items.map(async ({ _id, title, body, taskId, createdAt, read }): Promise<Infer<typeof inboxItem>> => {
      const item = { _id, title, body, createdAt, read };
      const task = taskId ? await ctx.db.get(taskId) : null;
      if (!task || task.ownerId !== ownerId) return item;

      const domain = task.domainId ? await ctx.db.get(task.domainId) : null;
      return {
        ...item,
        taskId: task._id,
        ...(domain?.ownerId === ownerId ? { domain: { name: domain.name, color: domain.color, icon: domain.icon } } : {}),
        ...(task.estimatedMinutes !== undefined ? { estimatedMinutes: task.estimatedMinutes } : {}),
      };
    }));
    return { items: enriched, unreadCount: row?.unreadCount ?? 0 };
  },
});
async function updateInbox(ctx: MutationCtx, id: Doc<"notifications">["_id"], dismiss: boolean) {
  const ownerId = await requireOwner(ctx);
  const item = await ctx.db.get(id);
  if (!item || item.ownerId !== ownerId) throw new ConvexError("Notification not available.");
  const row = await account(ctx, ownerId);
  if (!item.visible || item.createdAt <= (row?.clearedThrough ?? 0)) return null;
  await ctx.db.patch(id, { read: true, ...(dismiss ? { visible: false } : {}) });
  if (!item.read && row) await ctx.db.patch(row._id, { unreadCount: Math.max(0, (row.unreadCount ?? 0) - 1) });
  return null;
}
export const markRead = mutation({
  args: { id: v.id("notifications") }, returns: v.null(),
  handler: (ctx, { id }) => updateInbox(ctx, id, false),
});
export const dismiss = mutation({
  args: { id: v.id("notifications") }, returns: v.null(),
  handler: (ctx, { id }) => updateInbox(ctx, id, true),
});
export const clearAll = mutation({
  args: {}, returns: v.null(),
  handler: async ctx => {
    const row = await account(ctx, await requireOwner(ctx));
    if (row) await ctx.db.patch(row._id, {
      clearedThrough: Math.max(Date.now(), row.latestNotificationAt ?? 0, row.clearedThrough ?? 0), unreadCount: 0,
    });
    return null;
  },
});

const subscription = { endpoint: v.string(), p256dh: v.string(), auth: v.string(), platform: pushPlatform };
const isPushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
const byEndpoint = (ctx: QueryCtx, endpoint: string) => ctx.db.query("pushSubscriptions")
  .withIndex("by_endpoint", q => q.eq("endpoint", endpoint)).unique();
const devices = (ctx: QueryCtx, ownerId: string) => ctx.db.query("pushSubscriptions")
  .withIndex("by_owner", q => q.eq("ownerId", ownerId)).take(20);
function validateSubscription(endpoint: string, p256dh: string, auth: string) {
  let url: URL;
  try { url = new URL(endpoint); } catch { throw new ConvexError("Invalid push subscription."); }
  const host = url.hostname;
  if (endpoint.length > 2048 || url.protocol !== "https:" || url.port || url.username || url.password ||
    url.hash || !(host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" ||
      host === "web.push.apple.com" || host.endsWith(".notify.windows.com") || host.endsWith(".push.apple.com")) ||
    !/^[\w-]{87}=?$/.test(p256dh) || !/^[\w-]{22}(==)?$/.test(auth)) {
    throw new ConvexError("Unsupported push subscription.");
  }
}
export const registerPush = mutation({
  args: subscription, returns: v.null(),
  handler: async (ctx, args) => {
    const ownerId = await requireOwner(ctx);
    validateSubscription(args.endpoint, args.p256dh, args.auth);
    const prior = await byEndpoint(ctx, args.endpoint);
    if (prior && prior.ownerId !== ownerId && (prior.p256dh !== args.p256dh || prior.auth !== args.auth)) {
      throw new ConvexError("This device subscription is already registered.");
    }
    if ((!prior || prior.ownerId !== ownerId) && (await devices(ctx, ownerId)).length >= 20) {
      throw new ConvexError("Remove a device before enabling another.");
    }
    if (prior) await ctx.db.patch(prior._id, { ...args, ownerId });
    else await ctx.db.insert("pushSubscriptions", { ...args, ownerId });
    await syncOwnerNotifications(ctx, ownerId);
    if (prior && prior.ownerId !== ownerId) await syncOwnerNotifications(ctx, prior.ownerId);
    return null;
  },
});
export const unregisterPush = mutation({
  args: { endpoint: v.string() }, returns: v.null(),
  handler: async (ctx, { endpoint }) => {
    const ownerId = await requireOwner(ctx);
    const prior = await byEndpoint(ctx, endpoint);
    if (prior?.ownerId === ownerId) {
      await ctx.db.delete(prior._id);
      await syncOwnerNotifications(ctx, ownerId);
    }
    return null;
  },
});
export const pushDevices = query({
  args: {}, returns: v.array(v.object({ endpoint: v.string(), platform: pushPlatform })),
  handler: async ctx => {
    const ownerId = await owner(ctx);
    return ownerId ? (await devices(ctx, ownerId)).map(({ endpoint, platform }) => ({ endpoint, platform })) : [];
  },
});
export const pushReady = query({
  args: {}, returns: v.boolean(),
  handler: async ctx => Boolean(await owner(ctx)) && isPushConfigured(),
});
/** TEMPO-008 — Settings readiness; test-push readiness is intentionally separate. */
export const reminderStatus = query({
  args: {}, returns: v.object({ enabled: v.boolean(), initialized: v.boolean() }),
  handler: async ctx => {
    const ownerId = await requireOwner(ctx);
    const row = await account(ctx, ownerId);
    return { enabled: backgroundJobsEnabled(), initialized: row?.notificationScheduleVersion === 1 };
  },
});
export const sendTestPush = mutation({
  args: { endpoint: v.string(), requestId: v.string() },
  returns: v.number(),
  handler: async (ctx, { endpoint, requestId }) => {
    const ownerId = await requireOwner(ctx);
    const device = await byEndpoint(ctx, endpoint);
    if (!isPushConfigured() || device?.ownerId !== ownerId)
      throw new ConvexError("Enable notifications on this device first.");
    if (!/^[a-f0-9-]{36}$/.test(requestId))
      throw new ConvexError("Invalid test request.");
    const now = Date.now();
    const key = "test-push-rate-limit";
    const prior = await ctx.db.query("notifications")
      .withIndex("by_owner_key", q => q.eq("ownerId", ownerId).eq("key", key)).unique();
    if (prior && now < prior.createdAt + 5000) return prior.createdAt + 5000 - now;
    if (prior) await ctx.db.patch(prior._id, { createdAt: now });
    else await ctx.db.insert("notifications", {
      ownerId, key, title: "Tempo test notification", body: "", createdAt: now,
      visible: false, read: true,
    });
    await ctx.scheduler.runAfter(0, internal.notificationPush.send, {
      ownerId, key: "test:" + requestId, endpoint, title: "Tempo test notification",
      body: "This device can receive Tempo reminders.", expiresAt: now + 15000,
    });
    return 0;
  },
});
export const deliveryDevices = internalQuery({
  args: { ownerId: v.string(), digestSettings: v.optional(v.string()), taskId: v.optional(v.id("tasks")), notificationGeneration: v.optional(v.number()), notificationPreferences: v.optional(v.string()) },
  returns: v.array(v.object(subscription)),
  handler: async (ctx, { ownerId, digestSettings, taskId, notificationGeneration, notificationPreferences: expectedPreferences }) => {
    if (taskId) {
      const task = await ctx.db.get(taskId);
      if (!task || task.ownerId !== ownerId || task.status !== "open" || task.recurrenceCancelled) return [];
    }
    if (notificationGeneration !== undefined) {
      if (!taskId) return [];
      const schedule = await ctx.db.query("notificationSchedules")
        .withIndex("by_key", q => q.eq("key", "task:" + taskId)).unique();
      if (!schedule || schedule.ownerId !== ownerId || schedule.generation !== notificationGeneration) return [];
    }
    if (expectedPreferences !== undefined) {
      const row = await account(ctx, ownerId);
      if (!row || JSON.stringify(row.preferences) !== expectedPreferences) return [];
    }
    if (digestSettings !== undefined) {
      const row = await account(ctx, ownerId);
      if (!row || quietSettings(row.preferences) !== digestSettings) return [];
    }
    return (await devices(ctx, ownerId)).map(({ endpoint, p256dh, auth, platform }) => ({ endpoint, p256dh, auth, platform }));
  },
});
export const expirePush = internalMutation({
  args: { ownerId: v.string(), endpoint: v.string(), auth: v.string() }, returns: v.null(),
  handler: async (ctx, args) => {
    const prior = await byEndpoint(ctx, args.endpoint);
    if (prior?.ownerId === args.ownerId && prior.auth === args.auth) await ctx.db.delete(prior._id);
    return null;
  },
});

// Compatibility entry for already queued cron calls. New crons only reconcile due jobs.
export const processBatch = internalMutation({
  args: { cursor: v.optional(v.string()), now: v.optional(v.number()) }, returns: v.null(),
  handler: async ctx => {
    if (backgroundJobsEnabled()) await ctx.scheduler.runAfter(0,
      makeFunctionReference<"mutation", Record<string, never>>("notificationScheduling:bootstrapOwners"), {});
    return null;
  },
});
export const processOwner = internalMutation({
  args: { ownerId: v.string(), now: v.number(), cursor: v.optional(v.string()) }, returns: v.null(),
  handler: async (ctx, { ownerId, now, cursor }) => {
    if (!backgroundJobsEnabled()) return null;
    const row = await account(ctx, ownerId);
    if (!row) return null;
    const p = row.preferences;
    const canPush = isPushConfigured() && (await devices(ctx, ownerId)).length > 0;
    if (!p.inApp && !canPush) return null;
    if (!p.briefing && !p.rollForward && !p.upcoming && !p.deadlines && !p.overdue && !p.recurring && !p.subtasks) return null;
    const { date, time, weekday } = localTime(now, p.timezone);
    let added = 0;
    const createdAt = Math.max(Date.now(), (row.clearedThrough ?? 0) + 1);
    const add = async (r: Reminder) => { added += await addReminder(ctx, row, r, now, canPush, createdAt); };
    if (!cursor && p.briefing && p.briefingDays.includes(weekday) && time >= p.briefingTime) {
      const planned = (await ctx.db.query("tasks").withIndex("by_ownerId_and_status_and_workDate",
        q => q.eq("ownerId", ownerId).eq("status", "open").eq("workDate", date)).take(6))
        .filter(task => !task.recurrenceCancelled);
      await add({ key: ["briefing", date].join(":"), title: "Daily briefing",
        body: planned.length ? planned.slice(0, 3).map(task => task.title).join(" · ") + (planned.length > 3 ? " · More in Today" : "") : "No open tasks planned for today." });
    }
    if (!cursor && p.rollForward) {
      const carried = (await ctx.db.query("tasks").withIndex("by_ownerId_and_lastRolledOn",
        q => q.eq("ownerId", ownerId).eq("lastRolledOn", date)).take(31))
        .filter(task => task.status === "open" && !task.recurrenceCancelled);
      if (carried.length) await add({
        key: ["carried", date].join(":"), title: "Tasks rolled forward",
        body: carried.slice(0, 3).map(task => task.title).join(" · ") + (carried.length > 3 ? " · More in Today" : ""),
        ...(carried.length === 1 ? { taskId: carried[0]._id } : {}),
      });
    }
    const page = await ctx.db.query("tasks").withIndex("by_ownerId_and_status_and_workDate", q => q.eq("ownerId", ownerId).eq("status", "open"))
      .paginate({ cursor: cursor ?? null, numItems: 30 });
    for (const task of page.page) {
      if (task.recurrenceCancelled) continue;
      const taskId = task._id;
      const alert = async (key: string, title: string, body: string, expiresAt?: number, pushBody?: string) => add({ key: [taskId, key].join(":"), title, body, taskId, expiresAt, pushBody });
      const scheduled = task.schedule;
      const taskDate = task.timezone === p.timezone ? date : localTime(now, task.timezone).date;
      // When a task is created inside several reminder windows, send only the
      // most relevant lead. Earlier leads still send on time for existing tasks.
      const activeLead = (at: number, leads: number[]) =>
        now < at ? [...leads].sort((a, b) => a - b).find(lead => now >= at - lead * minute) : undefined;
      if (p.upcoming && scheduled.type === "fixed") {
        const lead = activeLead(scheduled.startAt, p.upcomingMinutes);
        if (lead !== undefined) {
          await alert(["upcoming", scheduled.startAt, lead].join(":"), "Upcoming task",
            task.title, scheduled.startAt, `${task.title} · Starts at ${localTime(scheduled.startAt, task.timezone).time}`);
        }
      }
      const dueDate = scheduled.type === "flexible" ? scheduled.dueDate : undefined;
      const dueAt = dueDate ? zonedTimestamp(shiftDate(dueDate, 1), "00:00", task.timezone) : undefined;
      if (dueAt != null && p.deadlines) {
        const lead = activeLead(dueAt, p.deadlineMinutes);
        if (lead !== undefined) {
          const label = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: task.timezone }).format(dueAt - 1);
          await alert(["deadline", dueAt, lead].join(":"), "Deadline approaching", task.title, dueAt, `${task.title} · Due ${label}`);
        }
      }
      if (p.overdue && dueAt != null && dueAt <= now) await alert(["overdue", taskDate].join(":"), "Overdue task", task.title);
      if (p.recurring && task.recurrence && task.workDate === taskDate) {
        await alert(["recurring", taskDate].join(":"), "Recurring task today", task.title);
      }
      if (p.subtasks) {
        for (const step of await subtaskSnapshot(ctx, task)) {
          if (step.completedAt === undefined && (step.scheduledDate ?? step.dueDate) === taskDate) {
            await alert(["step", step.id, taskDate].join(":"), "Subtask due today", step.title);
          }
        }
      }
    }
    if (added) await ctx.db.patch(row._id, { unreadCount: (row.unreadCount ?? 0) + added, latestNotificationAt: createdAt });
    if (!page.isDone) await ctx.scheduler.runAfter(0, internal.notifications.processOwner, { ownerId, now, cursor: page.continueCursor });
    return null;
  },
});
