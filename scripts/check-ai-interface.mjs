// TEMPO-009 Phase 3 — Real client lifecycle hook with controlled transport/timers; no live API calls.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
const realTimers = { setTimeout, clearTimeout, setInterval, clearInterval };
const realNow = Date.now;
const originalDocument = globalThis.document;
const originalClipboard = Object.getOwnPropertyDescriptor(globalThis.navigator, "clipboard");
let clipboardValue = "clipboard content", clipboardFailure = false;
const input = { selectionStart: 0, selectionEnd: 0, focus() {}, setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; } };
globalThis.document = { getElementById: () => input };
Object.defineProperty(globalThis.navigator, "clipboard", { configurable: true, value: { async readText() { if (clipboardFailure) throw new Error("permission denied"); return clipboardValue; } } });
let now = 1_000_000, timerSequence = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms) => { const id = ++timerSequence; timers.set(id, { fn, ms, interval: false }); return id; };
globalThis.setInterval = (fn, ms) => { const id = ++timerSequence; timers.set(id, { fn, ms, interval: true }); return id; };
globalThis.clearTimeout = globalThis.clearInterval = id => timers.delete(id);
Date.now = () => now;
let slots = [], cursor = 0, effects = [], dirty = false;
const fixture = { connected: true, authenticated: true, calls: [], action: null, query: undefined, queryArgs: [], userId: "user-a", sessionId: "session-a" };
globalThis.__aiInterface = fixture;
globalThis.__aiReact = {
  useState(initial) {
    const i = cursor++;
    if (!(i in slots)) slots[i] = { value: typeof initial === "function" ? initial() : initial };
    const slot = slots[i];
    return [slot.value, value => { const next = typeof value === "function" ? value(slot.value) : value; if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; } }];
  },
  useRef(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { ref: { current: initial } }; return slots[i].ref; },
  useCallback(fn, deps) { const i = cursor++; const prior = slots[i]; if (!prior || !deps.every((d, index) => Object.is(d, prior.deps[index]))) slots[i] = { fn, deps }; return slots[i].fn; },
  useId() { return "ai-test"; },
  useEffect(fn, deps) {
    const i = cursor++, prior = slots[i];
    if (!prior || !deps || deps.some((d, index) => !Object.is(d, prior.deps?.[index]))) {
      slots[i] = { deps, cleanup: prior?.cleanup };
      effects.push(() => { prior?.cleanup?.(); slots[i].cleanup = fn(); });
    }
  },
};
const compile = async file => {
  const result = await build({ entryPoints: [file], bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    plugins: [{ name: "ui-boundaries", setup(builder) {
      builder.onResolve({ filter: /^(react|convex\/react|@clerk\/nextjs)$/ }, args => ({ path: args.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ loader: "js", contents: args.path === "react" ? `export const {useState,useRef,useEffect,useCallback,useId}=globalThis.__aiReact;` : args.path === "@clerk/nextjs" ? `export const useAuth=()=>({userId:globalThis.__aiInterface.userId,sessionId:globalThis.__aiInterface.sessionId});` : `
        export const useConvexAuth=()=>({isAuthenticated:globalThis.__aiInterface.authenticated,isLoading:false});
        export const useConvexConnectionState=()=>({isWebSocketConnected:globalThis.__aiInterface.connected});
        export const useAction=()=>args=>{const f=globalThis.__aiInterface;f.calls.push(args);return f.action(args)};
        export const useQuery=(ref,args)=>{globalThis.__aiInterface.queryArgs.push(args);return args==='skip'?undefined:globalThis.__aiInterface.query};
      ` }));
    } }],
  });
  const m = { exports: {} }; new Function("require", "module", "exports", result.outputFiles[0].text)(createRequire(import.meta.url), m, m.exports); return m.exports;
};
const { useAiAssistant } = await compile("src/components/ai/hooks/use-ai-assistant.ts");
const { useAiAvailability, useAiIdentity } = await compile("src/components/ai/hooks/use-ai-availability.ts");
const { composeAiInstruction } = await compile("src/components/ai/ai-message-model.ts");
let args = ["user-a", "ai-input", true];
function render(hook = useAiAssistant, hookArgs = args) {
  let result;
  for (let i = 0; i < 12; i++) {
    dirty = false; cursor = 0; effects = []; result = hook(...hookArgs);
    for (const effect of effects) effect();
    if (!dirty) return result;
  }
  throw new Error("Hook fixture did not settle.");
}
function reset() { for (const slot of slots) if (typeof slot.cleanup === "function") slot.cleanup(); slots = []; timers.clear(); effects = []; }
function ready(subject = args[0]) { const m = render(); m.setAvailability({ enabled: true, subject, reason: "ready", model: "gemini-3.5-flash-lite", taskToolsEnabled: false, reviewRequired: true }); return render(); }
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const success = text => ({ ok: true, requestId: "fixture", response: { kind: "answer", message: text } });
try {
  let m = render(); assert.equal(m.canSend, false);
  m = ready("wrong-user"); m.updateDraft("Instruction"); m = render(); assert.equal(m.canSend, false);
  m = ready(); fixture.connected = false; m = render(); assert.equal(m.canSend, false); fixture.connected = true;
  m = ready(); m.updateDraft("Keep existing draft"); m = render();
  let pasteBlocked = false;
  m.markPasted({ currentTarget: { value: "Keep existing draft", selectionStart: 0, selectionEnd: 0 }, clipboardData: { getData: () => "x".repeat(8001) }, preventDefault() { pasteBlocked = true; } });
  m = render(); assert.equal(pasteBlocked, true); assert.equal(m.draft, "Keep existing draft"); assert.ok(m.error.includes("unchanged"));
  m = ready(); m.updateDraft(" "); m = render(); await m.submit(); assert.equal(fixture.calls.length, 0);
  m.updateDraft("x".repeat(8001)); m = render(); await m.submit(); assert.equal(fixture.calls.length, 0);

  m.updateDraft("Keyboard message"); m = render();
  const keyboardCalls = fixture.calls.length;
  for (const modifiers of [{ shiftKey: true }, { shiftKey: true, ctrlKey: true }, { nativeEvent: { isComposing: true } }, { nativeEvent: { keyCode: 229 } }]) {
    let prevented = false;
    m.onKeyDown({ key: "Enter", nativeEvent: {}, ...modifiers, preventDefault() { prevented = true; } });
    assert.equal(prevented, false); assert.equal(fixture.calls.length, keyboardCalls);
  }
  fixture.action = async () => success("Keyboard response");
  let enterPrevented = false;
  m.onKeyDown({ key: "Enter", nativeEvent: {}, preventDefault() { enterPrevented = true; } });
  assert.equal(enterPrevented, true); assert.equal(fixture.calls.length, keyboardCalls + 1);
  await Promise.resolve(); m = render();
  fixture.calls.length = 0;
  reset(); m = ready();
  const pending = deferred(); fixture.action = () => pending.promise;
  m.updateDraft("First instruction"); m = render();
  const first = m.submit(), double = m.submit();
  assert.equal(fixture.calls.length, 1, "synchronous ref prevents double sends");
  m = render(); assert.equal(m.busy, true); assert.equal(m.draft, "First instruction");
  assert.equal(render().messages.length, 1);
  pending.resolve(success("First answer")); await first; await double;
  m = render(); assert.equal(m.messages.length, 2); assert.equal(m.draft, "");
  m.updateDraft("Follow-up detail"); m = render();
  fixture.action = async () => ({ ok: true, response: { kind: "clarification", message: "Which date?" } });
  await m.submit(); m = render();
  assert.ok(fixture.calls.at(-1).text.includes("First instruction"));
  assert.ok(fixture.calls.at(-1).text.includes("First answer"));
  assert.equal(m.messages.at(-1).clarification, true);
  assert.equal(composeAiInstruction("x".repeat(8000), m.messages).length, 8000);
  assert.ok(composeAiInstruction("new", m.messages).length <= 8000);

  fixture.action = async () => ({ ok: false, code: "RATE_LIMITED", message: "Wait before retrying.", retryAfterMs: 1000 });
  m.updateDraft("Retry instruction"); m = render(); await m.submit(); m = render();
  const limitedId = fixture.calls.at(-1).requestId;
  assert.equal(m.cooldown, 1); assert.equal(m.canSend, false); assert.equal(m.draft, "Retry instruction");
  assert.match(m.error, /Please wait before sending/);
  now += 1100; for (const timer of [...timers.values()]) if (timer.interval) timer.fn();
  m = render(); fixture.action = async () => success("Retry answer"); await m.retryLast(); m = render();
  assert.equal(fixture.calls.at(-1).requestId, limitedId, "quota retry reuses unaccepted ID");
  assert.equal(m.error, null);

  fixture.action = async () => { throw new Error("private provider details must stay hidden"); };
  m.updateDraft("Transport uncertain"); m = render(); await m.submit(); m = render();
  const uncertainId = fixture.calls.at(-1).requestId;
  assert.ok(!m.error.includes("private provider"));
  fixture.action = async () => ({ ok: false, code: "DUPLICATE", message: "Duplicate" });
  await m.retryLast(); m = render(); assert.equal(fixture.calls.at(-1).requestId, uncertainId); assert.equal(m.canRetry, false);
  assert.ok(m.error.includes("No completed draft"));

  const stopped = deferred(); fixture.action = () => stopped.promise;
  m.updateDraft("Stop this response"); m = render(); const stopPromise = m.submit(); m = render(); m.stopWaiting(); m = render();
  assert.equal(m.busy, true); assert.equal(m.waiting, false); assert.equal(m.canSend, false);
  stopped.resolve(success("Late stopped answer")); await stopPromise; m = render();
  assert.equal(m.busy, false); assert.ok(!m.messages.some(x => x.text === "Late stopped answer"));

  const timed = deferred(); fixture.action = () => timed.promise;
  m.updateDraft("Timeout instruction"); m = render(); const timedPromise = m.submit(); m = render();
  const timer = [...timers.values()].find(t => !t.interval && t.ms === 45_000); assert.ok(timer); timer.fn(); m = render();
  assert.equal(m.busy, false); assert.equal(m.canRetry, true);
  timed.resolve(success("Late timed-out answer")); await timedPromise; m = render();
  assert.ok(!m.messages.some(x => x.text === "Late timed-out answer"));

  m.updateDraft("Keep this draft while closed"); m = render(); args[2] = false; m = render(); assert.equal(m.draft, "Keep this draft while closed");
  args[2] = true; m = render(); m.availabilityFailed(); m = render(); assert.equal(m.ready, false); assert.ok(m.connectionMessage.includes("kept"));
  m.reconnect(); m = render(); assert.equal(m.queryEpoch, 1); assert.equal(m.draft, "Keep this draft while closed");
  m = ready();
  const oldAccount = deferred(); fixture.action = () => oldAccount.promise;
  const oldPromise = m.submit(); reset(); args = ["user-b", "ai-input", true];
  m = render(); assert.equal(m.messages.length, 0); assert.equal(m.draft, "");
  oldAccount.resolve(success("Private old-account answer")); await oldPromise; m = render(); assert.equal(m.messages.length, 0);
  m = ready("user-a"); m.updateDraft("New account"); m = render(); assert.equal(m.canSend, false);
  m = ready("user-b"); fixture.action = async () => success("New account answer");
  await m.submit(); m = render(); assert.equal(m.messages.at(-1).text, "New account answer");
  assert.ok(!m.messages.some(x => x.text.includes("Private old-account")));
  m.markPasted(); m.updateDraft("Pasted message"); m = render(); await m.submit(); assert.equal(fixture.calls.at(-1).source, "pasted");
  m = render();
  let imageBlocked = false;
  m.markPasted({ clipboardData: { items: [{ kind: "file" }] }, preventDefault() { imageBlocked = true; } });
  m = render(); assert.equal(imageBlocked, true); assert.match(m.error, /not supported yet/);
  const proposal = { kind: "review", review: { proposalId: "proposal-user-b", kind: "create", values: { title: "Client proposal" }, reviewRequired: true, executable: false } };
  const references = [{ taskId: "owned-task", title: "Owned task" }];
  fixture.action = async () => ({ ok: true, response: { kind: "answer", message: "Draft ready for review.", proposal, references } });
  m.updateDraft("Prepare a client proposal"); m = render(); await m.submit(); m = render();
  assert.deepEqual(m.messages.at(-1).proposal, proposal); assert.deepEqual(m.messages.at(-1).references, references);
  assert.equal(fixture.calls.at(-1).timezone, Intl.DateTimeFormat().resolvedOptions().timeZone);
  assert.match(composeAiInstruction("Make it high priority", m.messages), /Client proposal/);
  assert.match(composeAiInstruction("Make it high priority", m.messages), /unsaved draft/);
  const beforeClarify = fixture.calls.length;
  m.clarifyDraft("Change the draft priority"); m = render();
  assert.equal(m.draft, "Change the draft priority"); assert.equal(fixture.calls.length, beforeClarify);
  m.discardProposal(m.messages.at(-1).id); m = render();
  assert.equal(m.messages.at(-1).proposal, undefined); assert.equal(m.messages.at(-1).discarded, true);
  assert.doesNotMatch(composeAiInstruction("new task", m.messages), /Client proposal/);
  assert.equal(fixture.calls.length, beforeClarify, "discard never calls task/backend actions");
  m.markSaved(m.messages.at(-1).id, { taskId: "confirmed-owned-task", kind: "create" }); m = render();
  assert.equal(m.messages.at(-1).proposal, undefined); assert.equal(m.messages.at(-1).saved.taskId, "confirmed-owned-task");
  assert.match(m.messages.at(-1).text, /created successfully/);
  assert.deepEqual(m.messages.at(-1).references, [{ taskId: "confirmed-owned-task", title: "Open task" }]);
  assert.match(composeAiInstruction("new request", m.messages), /Previous draft saved/);
  m.updateDraft("Recover after reconnect"); m = render();
  fixture.action = async () => { throw new Error("Simulated interrupted connection"); };
  await m.submit(); m = render();
  const recoveryRequest = fixture.calls.at(-1).requestId;
  const messagesBeforeRecovery = m.messages.length;
  fixture.action = async () => ({ ok: true, response: { kind: "answer", message: "Recovered draft.", proposal } });
  await m.submit(); m = render();
  assert.equal(fixture.calls.at(-1).requestId, recoveryRequest, "Send/Enter on unchanged uncertain input reuses original request instead of spending quota again");
  assert.equal(m.messages.length, messagesBeforeRecovery + 1, "recovery adds only assistant reply, not duplicate user bubble");
  assert.deepEqual(m.messages.at(-1).proposal, proposal);
  const older = { id: "older", role: "assistant", text: "Older draft", proposal };
  const discarded = { id: "latest", role: "assistant", text: "Latest draft", discarded: true };
  assert.match(composeAiInstruction("Revise", [older, discarded]), /Previous draft discarded/);
  assert.doesNotMatch(composeAiInstruction("Revise", [older, discarded]), /Client proposal/);
  const history = [
    { id: "1", role: "user", text: "Create a launch task" },
    { id: "2", role: "assistant", text: "Which domain?" },
    { id: "3", role: "user", text: "Product" },
    { id: "4", role: "assistant", text: "Which date?" },
  ];
  assert.match(composeAiInstruction("Tomorrow", history), /Create a launch task/);
  assert.match(composeAiInstruction("new", [{ id: "large", role: "user", text: "x".repeat(8000) }]), /Context incomplete/);
  reset();

  const reported = [];
  fixture.query = { enabled: true, subject: "user-b" };
  render(useAiAvailability, [false, true, value => reported.push(value)]); assert.equal(fixture.queryArgs.at(-1), "skip"); reset();
  render(useAiAvailability, [true, false, value => reported.push(value)]); assert.equal(fixture.queryArgs.at(-1), "skip"); reset();
  const report = value => reported.push(value);
  render(useAiAvailability, [true, true, report]); assert.deepEqual(fixture.queryArgs.at(-1), {}); reset();
  const keyA = render(useAiIdentity, []).accountKey; fixture.userId = "user-b"; fixture.sessionId = "session-b";
  assert.notEqual(render(useAiIdentity, []).accountKey, keyA); reset();
  const shell = await readFile("src/components/today/today-shell-config.tsx", "utf8");
  const mobile = shell.slice(shell.indexOf("export const mobileNavigation"), shell.indexOf("export type TodaySurfaceProps"));
  assert.deepEqual([...mobile.matchAll(/label: "([^"]+)"/g)].map(m => m[1]), ["Today", "My Tasks", "AI", "Domains", "Settings"]);
  const sheet = await readFile("src/components/ai/ai-assistant-sheet.tsx", "utf8");
  assert.match(sheet, /lg:!w-\[520px\]/); assert.match(sheet, /!h-dvh/); assert.match(sheet, /useAiAssistant/);
  assert.doesNotMatch(sheet, /dangerouslySetInnerHTML|SpeechRecognition|speechSynthesis/);
  assert.doesNotMatch(sheet, /clearConversation|Discuss an instruction|ShieldCheck/);
  assert.doesNotMatch(sheet, /pasteFromClipboard|Stop waiting/);
  assert.match(sheet, /border-b border-border/);
  assert.match(sheet, /model.workingPhrase/);
  assert.match(sheet, /AiProposalPreview/); assert.match(sheet, /onOpenTask\(reference.taskId\)/);
  const preview = await readFile("src/components/ai/ai-proposal-preview.tsx", "utf8");
  assert.match(preview, /Draft - not saved/); assert.doesNotMatch(preview, /useMutation|useAction|api\.ai\.confirmations/);
  console.log("PASS: AI UI session isolation, double-send guards, bounded follow-up context, draft retention, quota/uncertain retries, local stop/timeout, late-response suppression, query gating and mobile placement.");
} finally {
  reset(); Object.assign(globalThis, realTimers); Date.now = realNow;
  if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
  if (originalClipboard) Object.defineProperty(globalThis.navigator, "clipboard", originalClipboard); else delete globalThis.navigator.clipboard;
  delete globalThis.__aiReact; delete globalThis.__aiInterface;
}
