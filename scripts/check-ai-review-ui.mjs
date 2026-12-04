// TEMPO-009 Phase 5 - Real review lifecycle with controlled transport/React; no network or task writes.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { getFunctionName } from "convex/server";
const fixture = { open: true, authenticated: true, connected: true, calls: [], saved: [], handlers: {}, getFunctionName };
globalThis.__reviewFixture = fixture;
let slots = [], cursor = 0, effects = [], dirty = false;
globalThis.__reviewReact = {
  useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { value: typeof initial === "function" ? initial() : initial }; const slot = slots[i]; return [slot.value, value => { const next = typeof value === "function" ? value(slot.value) : value; if (!Object.is(slot.value, next)) { slot.value = next; dirty = true; } }]; },
  useRef(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { ref: { current: initial } }; return slots[i].ref; },
  useEffect(fn, deps) { const i = cursor++, prior = slots[i]; if (!prior || deps.some((value, index) => !Object.is(value, prior.deps[index]))) { slots[i] = { deps, cleanup: prior?.cleanup }; effects.push(() => { prior?.cleanup?.(); slots[i].cleanup = fn(); }); } },
};
const compiled = await build({ entryPoints: ["src/components/ai/hooks/use-ai-review.ts"], bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
  plugins: [{ name: "review-lifecycle-boundary", setup(builder) {
    builder.onResolve({ filter: /^(react|convex\/react)$/ }, args => ({ path: args.path, namespace: "review" }));
    builder.onLoad({ filter: /.*/, namespace: "review" }, args => ({ loader: "js", contents: args.path === "react" ? `export const {useState,useRef,useEffect}=globalThis.__reviewReact;` : `
      const invoke=(ref,args)=>{const f=globalThis.__reviewFixture;const name=f.getFunctionName(ref);f.calls.push({name,args});return f.handlers[name](args)};
      export const useConvex=()=>({query:invoke});
      export const useMutation=ref=>args=>invoke(ref,args);
      export const useConvexAuth=()=>({isAuthenticated:globalThis.__reviewFixture.authenticated});
      export const useConvexConnectionState=()=>({isWebSocketConnected:globalThis.__reviewFixture.connected});
    ` }));
  } }],
});
const module = { exports: {} }; new Function("require", "module", "exports", compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { useAiReview } = module.exports;
const onOpenChange = value => { fixture.open = value; };
const onSaved = (messageId, result) => fixture.saved.push({ messageId, result });
function render(hook = useAiReview, args = [fixture.open, onOpenChange, onSaved]) { for (let i = 0; i < 12; i++) { dirty = false; cursor = 0; effects = []; const result = hook(...args); for (const fn of effects) fn(); if (!dirty) return result; } throw new Error("Review hook did not settle"); }
function reset() { for (const slot of slots) slot.cleanup?.(); slots = []; effects = []; fixture.calls = []; fixture.saved = []; fixture.open = true; fixture.authenticated = true; fixture.connected = true; }
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const values = { title: "Proposed task", description: "AI description", priority: "high", timezone: "Asia/Kolkata", schedule: { type: "flexible", dueDate: "2026-12-05" }, subtasks: [{ title: "Keep step" }], requestId: "8c4defe5-f1f1-4bea-94ef-28cfc19b3b83" };
const review = { proposalId: "proposal-owned", kind: "edit", values, originalValues: { ...values, priority: "low" }, stepKeys: ["step-owned"], expectedStepIds: ["step-owned"], editScope: "future", reviewRequired: true, executable: false, expiresAt: Date.now() + 60_000 };
const saved = { taskId: "task-owned", kind: "edit", replayed: false };
function defaults() { fixture.handlers = { "ai/confirmations:status": async () => null, "ai/proposals:inspect": async () => ({ kind: "review", review }), "ai/confirmations:confirm": async () => saved }; }
try {
  defaults(); let directModel = render();
  assert.equal(fixture.calls.length, 0);
  const directPending = deferred(); fixture.handlers["ai/confirmations:confirm"] = () => directPending.promise;
  const directSave = directModel.saveDisplayed("direct-card", review);
  await directModel.saveDisplayed("direct-card", review);
  await Promise.resolve();
  const directCalls = fixture.calls.filter(call => call.name === "ai/confirmations:confirm");
  assert.equal(directCalls.length, 1, "one card click confirms once; double clicks are suppressed");
  assert.ok(!fixture.calls.some(call => call.name === "ai/proposals:inspect"), "card saves exactly displayed data, not a silently refreshed proposal");
  assert.deepEqual(directCalls[0].args.values, { ...values, domainId: undefined });
  assert.deepEqual(directCalls[0].args.stepKeys, review.stepKeys); assert.equal(directCalls[0].args.editScope, "future");
  assert.equal(directCalls[0].args.confirmed, true); assert.equal(render().session, null, "direct save never opens a form");
  directPending.reject(new Error("Synthetic interrupted save")); await directSave;
  directModel = render(); assert.match(directModel.error, /draft is kept/); assert.equal(fixture.saved.length, 0);
  fixture.handlers["ai/confirmations:confirm"] = async () => saved;
  await directModel.saveDisplayed("direct-card", review);
  assert.equal(fixture.calls.filter(call => call.name === "ai/confirmations:confirm")[1].args.requestId, directCalls[0].args.requestId, "direct-save retry retains its payload UUID");
  assert.equal(fixture.saved.length, 1); assert.equal(fixture.open, true);
  reset(); defaults(); fixture.handlers["ai/confirmations:status"] = async () => saved;
  directModel = render(); await directModel.saveDisplayed("direct-recovered", review);
  assert.equal(fixture.calls.length, 1); assert.equal(fixture.saved.length, 1, "receipt recovery never reapplies a direct save");
  reset();
  defaults(); let model = render(); assert.equal(fixture.calls.length, 0, "mount does not inspect or save");
  await model.openReview("message-a", review); model = render();
  assert.deepEqual(fixture.calls.map(call => call.name), ["ai/confirmations:status", "ai/proposals:inspect"]);
  assert.equal(fixture.open, false); assert.deepEqual(model.session.review, review); assert.equal(fixture.saved.length, 0);
  const edited = { ...values, title: "Human reviewed title", estimatedMinutes: 45, requestId: "7211bbdc-e32c-46b2-a92f-e869da0d699a" };
  const pending = deferred(); fixture.handlers["ai/confirmations:confirm"] = () => pending.promise;
  const first = model.save(edited, ["step-owned"]);
  await assert.rejects(() => model.save(edited, ["step-owned"]), /already running/);
  const confirmCalls = () => fixture.calls.filter(call => call.name === "ai/confirmations:confirm");
  assert.equal(confirmCalls().length, 1); const confirmation = confirmCalls()[0].args;
  assert.equal(confirmation.confirmed, true); assert.equal(confirmation.values.title, "Human reviewed title");
  assert.equal(confirmation.values.estimatedMinutes, 45); assert.equal(confirmation.values.requestId, values.requestId);
  assert.equal(confirmation.editScope, "future"); assert.deepEqual(confirmation.stepKeys, ["step-owned"]);
  model.closeReview(); assert.ok(render().session, "cannot dismiss while confirmation in flight");
  pending.reject(new Error("Synthetic lost response")); await assert.rejects(() => first, /lost response/); model = render();
  assert.equal(model.session.review.proposalId, review.proposalId); assert.equal(fixture.saved.length, 0);
  fixture.handlers["ai/confirmations:confirm"] = async () => ({ ...saved, replayed: true });
  await model.save(edited, ["step-owned"]); assert.equal(confirmCalls()[1].args.requestId, confirmation.requestId);
  assert.equal(fixture.saved.length, 1); assert.equal(fixture.saved[0].messageId, "message-a");
  await model.save({ ...edited, estimatedMinutes: 90 }, ["step-owned"]);
  assert.notEqual(confirmCalls()[2].args.requestId, confirmation.requestId, "changed reviewed payload gets a new request key");
  model.closeReview(); model = render(); assert.equal(model.session, null); assert.equal(fixture.open, true);

  reset(); defaults(); fixture.handlers["ai/confirmations:status"] = async () => ({ taskId: "already-saved", kind: "create" });
  model = render(); await model.openReview("recovered", review); model = render();
  assert.equal(fixture.calls.length, 1); assert.equal(model.session, null); assert.equal(fixture.saved[0].result.taskId, "already-saved");
  assert.ok(!fixture.calls.some(call => call.name === "ai/confirmations:confirm"));

  reset(); defaults(); fixture.handlers["ai/proposals:inspect"] = async () => ({ kind: "clarification", issues: [{ path: "changes", message: "Task changed while reviewing." }], choices: [] });
  model = render(); await model.openReview("stale", review); model = render();
  assert.equal(model.session, null); assert.match(model.error, /Task changed/); assert.equal(fixture.open, true); assert.equal(fixture.saved.length, 0);

  reset(); defaults(); const delayed = deferred(); fixture.handlers["ai/proposals:inspect"] = () => delayed.promise;
  model = render(); const opening = model.openReview("late", review); await Promise.resolve(); await Promise.resolve();
  fixture.open = false; model = render(); delayed.resolve({ kind: "review", review }); await opening; model = render();
  assert.equal(model.session, null, "closing chat suppresses late inspection opening"); assert.equal(fixture.saved.length, 0);

  reset(); defaults(); model = render(); await model.openReview("old-account", review); model = render();
  const old = deferred(); fixture.handlers["ai/confirmations:confirm"] = () => old.promise;
  const oldSave = model.save(edited, ["step-owned"]); reset(); defaults(); model = render();
  old.resolve(saved); await oldSave; model = render(); assert.equal(model.session, null); assert.equal(fixture.saved.length, 0, "unmounted account cannot display old save result");
  fixture.connected = false; assert.equal(render().canSave, false); fixture.connected = true; fixture.authenticated = false; assert.equal(render().canSave, false);
  reset();
  const formBundle = await build({ entryPoints: ["src/components/tasks/use-task-form-state.tsx"], bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    plugins: [{ name: "shared-form-prefill", setup(builder) {
      builder.onResolve({ filter: /^(react|sonner)$/ }, args => ({ path: args.path, namespace: "form" }));
      builder.onLoad({ filter: /.*/, namespace: "form" }, args => ({ loader: "js", contents: args.path === "react" ? `export const {useState,useRef,useEffect}=globalThis.__reviewReact;` : `export const toast={error(){}};` }));
    } }],
  });
  const formModule = { exports: {} }; new Function("require", "module", "exports", formBundle.outputFiles[0].text)(createRequire(import.meta.url), formModule, formModule.exports);
  const originalWindow = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    const baseline = { ...values, title: "Original saved title", priority: "low", schedule: { type: "flexible", dueDate: "2026-01-01" }, subtasks: [{ id: "original-step", title: "Original step" }] };
    const proposed = { ...values, estimatedMinutes: 90, allowOverlap: true, subtasks: [{ title: "Proposed retained step" }, { title: "New step" }] };
    const model = render(formModule.exports.useTaskFormState, [{ domains: [], canSubmit: true, editingTask: baseline, initialValues: proposed,
      initialStepKeys: ["original-step", "proposal-new-step"], initialEditScope: "future", lockEditScope: true,
      initialDomainLabel: "Product", onCreate() {}, onOpenChange() {}, setSaving() {}, saving: false, inFlightRef: { current: false } }]);
    assert.equal(model.editingTask, baseline); assert.equal(model.title, "Proposed task"); assert.equal(model.priority, "high");
    assert.equal(model.timezone, "Asia/Kolkata"); assert.equal(model.dueDate, "2026-12-05");
    assert.equal(model.customHours, "1"); assert.equal(model.customMinutes, "30"); assert.equal(model.allowOverlap, true);
    assert.equal(model.editScope, "future"); assert.equal(model.lockEditScope, true);
    assert.deepEqual(model.steps.map(step => step.key), ["original-step", "proposal-new-step"]);
    assert.deepEqual(model.steps.map(step => step.title), ["Proposed retained step", "New step"]);
  } finally { reset(); if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow; }
  const taskFormBundle = await build({ entryPoints: ["src/components/tasks/task-form.tsx"], bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    plugins: [{ name: "explicit-confirm-form-handler", setup(builder) {
      builder.onResolve({ filter: /^(react|\.\/use-task-form-state)$/ }, args => ({ path: args.path, namespace: "confirm-form" }));
      builder.onLoad({ filter: /.*/, namespace: "confirm-form" }, args => ({ loader: "js", contents: args.path === "react" ? `export const {useState,useRef,useEffect}=globalThis.__reviewReact; export const useId=()=>"fixture-id";` : `export const useTaskFormState=input=>({title:"Reviewed title",canSubmit:true,saving:false,error:null,onOpenChange(){},setErrors(){},setError(){}});` }));
    } }],
  });
  const taskFormModule = { exports: {} }; new Function("require", "module", "exports", taskFormBundle.outputFiles[0].text)(createRequire(import.meta.url), taskFormModule, taskFormModule.exports);
  for (const [requireExplicitSubmit, tagName, key, expected] of [
    [true, "INPUT", "Enter", true], [true, "TEXTAREA", "Enter", false],
    [true, "BUTTON", "Enter", false], [true, "INPUT", "a", false], [false, "INPUT", "Enter", false],
  ]) {
    reset(); const element = render(taskFormModule.exports.TaskForm, [{ requireExplicitSubmit }]);
    assert.equal(element.type, "form"); let prevented = false;
    element.props.onKeyDown({ key, target: { tagName }, preventDefault() { prevented = true; } });
    assert.equal(prevented, expected, `explicit=${requireExplicitSubmit}, target=${tagName}, key=${key}`);
  }
  console.log("PASS: review UI has no autosave, fresh inspect/receipt recovery, edited final values/scope/keys, double-save guard, stable retry UUID, retained failures and late-account/close suppression.");
} finally { reset(); delete globalThis.__reviewReact; delete globalThis.__reviewFixture; }
