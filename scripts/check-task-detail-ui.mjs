// TEMPO-007: offline rendering and the real linked-task submit callback.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";

const calls = [];
let failLink = false;
globalThis.__detailTest = {
  threads: [],
  sheet: null,
  mutations: async (name, args) => {
    calls.push({ name, args });
    if (name === "tasks:create") return "related-task";
    if (name === "taskDetails:createThread") return "new-thread";
    if (name === "taskDetails:linkTask" && failLink) throw new Error("Temporary failure");
    return null;
  },
};
const result = await build({
  stdin: {
    contents: `
      import React from "react";
      import { renderToStaticMarkup } from "react-dom/server";
      import { CreateLinkedTask } from "./src/components/tasks/thread-relationships";
      import { DetailSubtasks } from "./src/components/tasks/detail-subtasks";
      import { DetailNotes } from "./src/components/tasks/detail-notes";
      import { DetailThreads } from "./src/components/tasks/detail-threads";
      import { DetailSummary } from "./src/components/tasks/detail-summary";
      import { DetailActivity } from "./src/components/tasks/detail-activity";
      export const render = (part, task, extra = {}) => {
        const actions = { onSetCompleted: async () => {}, onSetProgress: async () => {}, onOpenTask: () => {} };
        const components = { subtasks: DetailSubtasks, notes: DetailNotes, threads: DetailThreads, activity: DetailActivity };
        if (part === "create") return renderToStaticMarkup(<CreateLinkedTask task={task} onClose={() => {}} onCreated={extra.onCreated} threadId={extra.threadId} />);
        if (part === "summary") return renderToStaticMarkup(<DetailSummary model={{ task, ...actions, busy: false, setBusy: () => {}, scheduleText: "Flexible schedule", progress: 0 }} />);
        const Component = components[part];
        return renderToStaticMarkup(<Component task={task} {...actions} />);
      };
    `,
    loader: "tsx", resolveDir: process.cwd(),
  },
  bundle: true, platform: "node", format: "cjs", packages: "external", jsx: "automatic", write: false,
  plugins: [{
    name: "offline-detail-services",
    setup(builder) {
      builder.onResolve({ filter: /^convex\/react$/ }, () => ({ path: "convex-react", namespace: "detail-test" }));
      builder.onResolve({ filter: /\/create-task-sheet$/ }, () => ({ path: "task-sheet", namespace: "detail-test" }));
      builder.onLoad({ filter: /.*/, namespace: "detail-test" }, ({ path }) => ({
        contents: path === "task-sheet"
          ? "export function CreateTaskSheet(props) { globalThis.__detailTest.sheet = props; return null; }"
          : `import { getFunctionName } from "convex/server";
            export const useMutation = ref => args => globalThis.__detailTest.mutations(getFunctionName(ref), args);
            export const useQuery = () => globalThis.__detailTest.threads;
            export const usePaginatedQuery = ref => ({ results: getFunctionName(ref) === "taskDetails:listActivity" ? globalThis.__detailTest.activity ?? [] : [], status: "Exhausted", loadMore: () => {} });`,
        loader: "js", resolveDir: process.cwd(),
      }));
    },
  }],
});
const loaded = { exports: {} };
new Function("require", "module", "exports", result.outputFiles[0].text)(createRequire(import.meta.url), loaded, loaded.exports);
const task = {
  _id: "parent-task", _creationTime: Date.parse("2026-12-03T08:00Z"), title: "Parent task", priority: "medium",
  status: "open", progress: "not_started", timezone: "UTC", workDate: "2026-12-03", schedule: { type: "flexible" }, subtasks: [], domain: null,
};
const { render } = loaded.exports;
const subtasks = render("subtasks", task);
assert.doesNotMatch(subtasks, />\s*Add step\s*</);
assert.equal((subtasks.match(/aria-label="New subtask title"/g) ?? []).length, 1);
assert.match(subtasks, /aria-label="Subtask completion"/);
const notes = render("notes", task);
assert.equal((notes.match(/>Add note</g) ?? []).length, 1);
assert.doesNotMatch(notes, /Write a note/);
assert.match(render("summary", task), /More details/);
assert.match(render("threads", task), /Create linked task/);
globalThis.__detailTest.threads = [{ _id: "selected-thread", name: "Selected thread", taskCount: 1 }];
assert.match(render("threads", task), /New thread/);
assert.match(render("threads", task), /Link existing task/);
globalThis.__detailTest.activity = [
  { _id: "event-1", timestamp: Date.parse("2026-12-03T08:00Z"), eventType: "rolled_forward", description: "Rolled forward", actorName: "Tempo" },
  { _id: "event-2", timestamp: Date.parse("2026-12-03T07:00Z"), eventType: "task_created", description: "Created" },
];
assert.equal((render("activity", task).match(/3 Dec 2026/g) ?? []).length, 1, "activity labels a local day once");
let created;
const values = { title: "Related task", priority: "medium", timezone: "UTC", schedule: { type: "flexible" }, subtasks: [], requestId: "stable-task-request" };
render("create", task, { onCreated: id => { created = id; } });
await globalThis.__detailTest.sheet.onCreate(values);
assert.deepEqual(calls.map(call => call.name), ["tasks:create", "taskDetails:createThread"]);
assert.equal(calls[1].args.taskId, task._id);
assert.equal(calls[1].args.relatedTaskId, "related-task");
assert.equal(created, "new-thread");
calls.length = 0;
render("create", task, { threadId: "selected-thread", onCreated: id => { created = id; } });
failLink = true;
await assert.rejects(() => globalThis.__detailTest.sheet.onCreate(values));
failLink = false;
await globalThis.__detailTest.sheet.onCreate(values);
assert.equal(calls.some(call => call.name === "taskDetails:createThread"), false, "selected thread is reused");
assert.equal(calls.filter(call => call.name === "tasks:create").every(call => call.args.requestId === values.requestId), true, "retry retains task idempotency key");
assert.equal(created, "selected-thread");
delete globalThis.__detailTest;
console.log("PASS: task detail UI, single subtask/note entry points, day grouping, new/existing thread creation and retry keys.");
