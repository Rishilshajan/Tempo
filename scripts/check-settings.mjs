// TEMPO-008: shared validation, real settings hooks, draft recovery and enabled-device fanout.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { context } from "./check-task-handlers.mjs";

const bundle = async (entryPoints, plugins = []) => {
  const result = await build({ entryPoints, bundle: true, platform: "node", format: "cjs", packages: "external", write: false, plugins });
  const loaded = { exports: {} };
  new Function("require", "module", "exports", result.outputFiles[0].text)(createRequire(import.meta.url), loaded, loaded.exports);
  return loaded.exports;
};
const notifications = await bundle(["convex/notifications.ts"]);
const { DEFAULT_NOTIFICATION_PREFERENCES: defaults } = await bundle(["convex/notificationFields.ts"]);
const { notificationPreferenceIssue, notificationPreferencesEqual } = await bundle(["src/lib/validation/notification-preferences.ts"]);
const owner = context("settings-check-owner");
for (const patch of [
  { upcoming: true, upcomingMinutes: [] }, { deadlines: true, deadlineMinutes: [] },
  { briefing: true, briefingDays: [] }, { quietEnabled: true, quietDays: [] },
  { quietEnabled: true, quietStart: "22:00", quietEnd: "22:00" },
]) {
  assert.ok(notificationPreferenceIssue({ ...defaults, ...patch }));
  await assert.rejects(() => notifications.savePreferences._handler(owner, { preferences: { ...defaults, ...patch } }));
}
assert.equal(notificationPreferenceIssue({ ...defaults, upcoming: false, upcomingMinutes: [], briefing: false, briefingDays: [] }), null);
assert.equal(notificationPreferencesEqual(defaults, { ...defaults, briefingDays: [...defaults.briefingDays].reverse() }), true);

const storage = new Map();
const listeners = new Map();
globalThis.sessionStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
globalThis.window = { addEventListener() {}, removeEventListener() {}, confirm: () => false };
globalThis.document = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
globalThis.Element = class {};
const runtime = globalThis.__settingsCheck = {
  slots: [], cursor: 0, pending: [], saved: structuredClone(defaults), saveCalls: 0,
  state(initial) {
    const index = this.cursor++;
    if (!(index in this.slots)) this.slots[index] = typeof initial === "function" ? initial() : initial;
    return [this.slots[index], next => { this.slots[index] = typeof next === "function" ? next(this.slots[index]) : next; }];
  },
  ref(initial) { const index = this.cursor++; return this.slots[index] ??= { current: initial }; },
  effect(callback, deps) {
    const index = this.cursor++, previous = this.slots[index];
    if (!previous || deps.some((value, i) => value !== previous.deps[i])) this.pending.push(() => {
      previous?.cleanup?.(); this.slots[index] = { deps, cleanup: callback() };
    });
  },
};
const plugin = {
  name: "settings-hook-fixtures",
  setup(builder) {
    builder.onResolve({ filter: /^(react|sonner|convex\/react|@clerk\/nextjs|@dnd-kit\/core|@dnd-kit\/sortable)$/ }, args => ({ path: args.path, namespace: "settings-fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "settings-fixture" }, ({ path }) => ({
      resolveDir: process.cwd(), loader: "js",
      contents: path === "react" ? `export const useState = x => globalThis.__settingsCheck.state(x); export const useRef = x => globalThis.__settingsCheck.ref(x); export const useEffect = (f,d) => globalThis.__settingsCheck.effect(f,d);`
        : path === "sonner" ? `export const toast={success:()=>{},error:()=>{}};`
        : path === "@clerk/nextjs" ? `export const useUser = () => ({user:{id:"fixture-owner"}});`
        : path === "convex/react" ? `import {getFunctionName} from "convex/server"; export const useQuery = ref => getFunctionName(ref).endsWith(":reminderStatus") ? {enabled:false,initialized:false} : globalThis.__settingsCheck.saved; export const useMutation = () => async ({preferences}) => {globalThis.__settingsCheck.saveCalls++;globalThis.__settingsCheck.saved=preferences;};`
        : path === "@dnd-kit/core" ? `export const KeyboardSensor=0,PointerSensor=1;export const useSensor=()=>({});export const useSensors=(...x)=>x;`
        : `export const sortableKeyboardCoordinates=()=>{};export const arrayMove=(rows,from,to)=>{const copy=[...rows];copy.splice(to,0,copy.splice(from,1)[0]);return copy;};`,
    }));
  },
};
const { useDomainSettings } = await bundle(["src/components/domains/hooks/use-domain-settings.tsx"], [plugin]);
const { useReminderPreferences } = await bundle(["src/components/notifications/hooks/use-reminder-preferences.ts"], [plugin]);
const render = (hook, args) => { runtime.cursor = 0; const model = hook(args); for (const effect of runtime.pending.splice(0)) effect(); return model; };
const reset = () => { for (const slot of runtime.slots) slot?.cleanup?.(); runtime.slots = []; };
let fail = true;
const domainArgs = { domains: [{ _id: "one" }, { _id: "two" }], loading: false, onReorder: async () => { if (fail) throw new Error("offline"); } };
let domain = render(useDomainSettings, domainArgs);
await domain.move({ active: { id: "one" }, over: { id: "two" } });
domain = render(useDomainSettings, domainArgs);
assert.equal(domain.status, "error", "failed reorder must not display Saved");
assert.deepEqual(domain.rows.map(row => row._id), ["one", "two"]);
fail = false; await domain.retry();
assert.equal(render(useDomainSettings, domainArgs).status, "saved");
reset();
const onDraft = () => {};
let form = render(useReminderPreferences, onDraft);
form = render(useReminderPreferences, onDraft);
form.update("upcomingMinutes", []); form = render(useReminderPreferences, onDraft);
await form.submit();
assert.equal(runtime.saveCalls, 0, "client blocks the same invalid selections as server");
form.update("upcomingMinutes", defaults.upcomingMinutes); form = render(useReminderPreferences, onDraft);
assert.equal(form.changed, false, "reverting edits restores clean state");
form.update("inApp", false); form = render(useReminderPreferences, onDraft);
const button = new globalThis.Element();
button.getAttribute = () => null;
button.closest = query => query === "a, button" ? button : { getAttribute: () => "Settings sections" };
let blocked = false;
listeners.get("click")({ target: button, preventDefault: () => { blocked = true; }, stopImmediatePropagation() {} });
assert.equal(blocked, true, "declined navigation keeps the draft open");
button.getAttribute = name => name === "data-workspace-overlay" ? "ai" : null;
let aiBlocked = false;
listeners.get("click")({ target: button, preventDefault: () => { aiBlocked = true; }, stopImmediatePropagation() {} });
assert.equal(aiBlocked, false, "opening AI preserves Settings rather than navigating away from its draft");
reset(); form = render(useReminderPreferences, onDraft); form = render(useReminderPreferences, onDraft);
assert.equal(form.preferences.inApp, false, "draft survives section unmount/remount");
await form.submit();
assert.equal(storage.size, 0, "successful save clears recovery draft");
reset();

const deliveries = [];
globalThis.__pushSettingsCheck = async (device, payload) => { deliveries.push({ device, payload: JSON.parse(payload) }); };
const push = await bundle(["convex/notificationPush.ts"], [{ name: "push-fixture", setup(builder) {
  builder.onResolve({ filter: /^web-push$/ }, () => ({ path: "push", namespace: "push-fixture" }));
  builder.onLoad({ filter: /.*/, namespace: "push-fixture" }, () => ({ contents: "export default {sendNotification:(...args)=>globalThis.__pushSettingsCheck(...args)};", loader: "js" }));
} }]);
const previous = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"].map(key => [key, process.env[key]]);
for (const [key] of previous) process.env[key] = "fixture-value";
const endpoints = ["https://fcm.googleapis.com/settings-desktop", "https://web.push.apple.com/settings-mobile"];
for (const [index, endpoint] of endpoints.entries()) await notifications.registerPush._handler(owner, { endpoint, p256dh: "a".repeat(87), auth: "b".repeat(22), platform: index ? "mobile" : "desktop" });
await push.send._handler({ runQuery: (_ref, args) => notifications.deliveryDevices._handler(context(null), args), scheduler: context(null).scheduler }, { ownerId: "settings-check-owner", title: "Reminder", body: "Delivery", key: "fixture" });
assert.deepEqual(deliveries.map(row => row.device.endpoint).sort(), [...endpoints].sort(), "reminders fan out to all enabled owner devices");
await notifications.unregisterPush._handler(owner, { endpoint: endpoints[0] });
deliveries.length = 0;
await push.send._handler({ runQuery: (_ref, args) => notifications.deliveryDevices._handler(context(null), args), scheduler: context(null).scheduler }, { ownerId: "settings-check-owner", title: "Reminder", body: "Delivery", key: "fixture-after-disable" });
assert.deepEqual(deliveries.map(row => row.device.endpoint), [endpoints[1]], "disabling desktop does not disable the enabled mobile device");
for (const [key, value] of previous) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
delete globalThis.__settingsCheck; delete globalThis.__pushSettingsCheck;
console.log("PASS: shared settings validation, failed reorder/retry, dirty navigation, draft recovery and desktop/mobile fanout.");
