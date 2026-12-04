// TEMPO-009 Phase 4 — Real internal lookup handler, isolated owner fixtures and indexed-read instrumentation.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
const bundled = await build({ entryPoints: ["convex/ai/workspace.ts"], bundle: true, platform: "node", format: "cjs", packages: "external", write: false });
const module = { exports: {} };
new Function("require", "module", "exports", bundled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const { lookup } = module.exports;
const tables = { tasks: [], domains: [], subtasks: [] };
const reads = [];
const directReads = [];
const valueAt = (row, field) => field.split(".").reduce((value, key) => value?.[key], row);
const db = {
  normalizeId(table, id) { return table === "tasks" && /^task-[a-z0-9-]+$/.test(id) ? id : null; },
  async get(id) { directReads.push(id); return structuredClone(Object.values(tables).flat().find(row => row._id === id) ?? null); },
  query(table) {
    const predicates = [];
    let index, direction = "asc";
    const selection = {
      eq(field, value) { predicates.push(row => valueAt(row, field) === value); return this; },
      search(field, value) { predicates.push(row => String(valueAt(row, field)).toLowerCase().includes(value.toLowerCase())); return this; },
    };
    return {
      withIndex(name, define) { index = name; define?.(selection); return this; },
      withSearchIndex(name, define) { index = name; define(selection); return this; },
      order(value) { direction = value; return this; },
      async take(limit) {
        assert.ok(index, `${table} read requires an index`);
        assert.ok(limit > 0 && limit <= 51, `${table} read must be bounded`);
        reads.push({ table, index, limit });
        const rows = tables[table].filter(row => predicates.every(predicate => predicate(row)));
        if (direction === "desc") rows.reverse();
        return structuredClone(rows.slice(0, limit));
      },
      collect() { throw new Error("Unbounded lookup is forbidden"); },
      filter() { throw new Error("Database filter is forbidden"); },
    };
  },
  insert() { throw new Error("Lookup must never insert"); },
  patch() { throw new Error("Lookup must never patch"); },
  delete() { throw new Error("Lookup must never delete"); },
};
const ctx = owner => ({ db, auth: { async getUserIdentity() { return owner ? { tokenIdentifier: owner } : null; } } });
const run = (owner, query, selectedTaskReference) => lookup._handler(ctx(owner), {
  query: { mode: "recent", title: null, date: null, ...query },
  ...(selectedTaskReference !== undefined ? { selectedTaskReference } : {}),
});
const task = (id, ownerId, title, overrides = {}) => ({
  _id: id, _creationTime: 1, ownerId, title, priority: "medium", status: "open", workDate: "2026-12-04", timezone: "UTC", schedule: { type: "flexible", dueDate: "2026-12-05" },
  subtasks: [{ id: `${id}-step`, title: "Owned step" }], ...overrides,
});
const reset = () => { for (const rows of Object.values(tables)) rows.length = 0; reads.length = 0; directReads.length = 0; };

await assert.rejects(() => run(null, {}), /Sign in/);
assert.equal(reads.length, 0, "unauthenticated requests cannot touch workspace");
tables.tasks.push(task("task-a", "a", "Report"), task("task-b", "b", "Secret report"));
tables.domains.push({ _id: "domain-a", ownerId: "a", name: "Product" }, { _id: "domain-b", ownerId: "b", name: "Private" });
let result = await run("a", {});
assert.deepEqual(result.tasks.map(row => row.id), ["task-a"]);
assert.deepEqual(result.domains.map(row => row.id), ["domain-a"]);
assert.doesNotMatch(JSON.stringify(result), /Secret report|Private|task-b|domain-b/);
assert.equal(result.tasks[0].subtasks[0].key, "task-a-step");
result = await run("b", {}); assert.deepEqual(result.tasks.map(row => row.id), ["task-b"]);

reads.length = 0;
result = await run("a", { mode: "none" }); assert.equal(result.tasks.length, 0);
assert.ok(reads.every(read => read.table === "domains"), "no-task lookup must not read task records");
result = await run("a", { mode: "title", title: "Secret" }); assert.equal(result.tasks.length, 0);
result = await run("a", { mode: "title", title: "Report" }); assert.equal(result.tasks.length, 1);
assert.equal(reads.at(-1).index, "search_title");

tables.tasks.push(task("task-date", "a", "Tomorrow", { workDate: "2026-12-05", schedule: { type: "flexible", dueDate: "2026-12-06" } }));
result = await run("a", { mode: "workDate", date: "2026-12-04" }); assert.deepEqual(result.tasks.map(row => row.id), ["task-a"]);
assert.equal(reads.at(-1).index, "by_ownerId_and_workDate");
result = await run("a", { mode: "dueDate", date: "2026-12-06" }); assert.deepEqual(result.tasks.map(row => row.id), ["task-date"]);
assert.equal(reads.at(-1).index, "by_ownerId_and_schedule_type_and_schedule_dueDate");
for (const query of [{ mode: "title", title: " " }, { mode: "workDate" }, { mode: "dueDate", date: "not-a-date" }, { mode: "recent", ownerId: "b" }]) {
  await assert.rejects(() => run("a", query), /valid task search/);
}

tables.tasks.push(task("task-cancelled", "a", "Cancelled", { recurrenceCancelled: true }));
reads.length = 0;
result = await run("a", { mode: "title", title: "A misleading full choice label" }, "task-a");
assert.deepEqual(result.tasks.map(row => row.id), ["task-a"], "explicit reference wins over model title selector");
assert.ok(directReads.includes("task-a"));
assert.ok(reads.every(read => read.table !== "tasks"), "explicit reference needs one direct task read, not a search");
for (const unavailable of ["task-b", "task-missing", "task-cancelled", "invalid-reference"]) {
  reads.length = 0;
  result = await run("a", { mode: "recent" }, unavailable);
  assert.deepEqual(result.tasks, [], `${unavailable} cannot fall back to unrelated owned records`);
  assert.ok(reads.every(read => read.table !== "tasks"));
}

reset();
tables.tasks.push(task("normalized", "a", "Normalized", { subtasksNormalized: true, subtasks: [{ id: "stale", title: "Stale embedded step" }] }));
tables.subtasks.push({ _id: "normalized-step", parentTaskId: "normalized", title: "Current step", position: 0, dueDate: "2026-12-04", completedAt: 1 }, { _id: "foreign-step", parentTaskId: "foreign", title: "Private step", position: 0 });
result = await run("a", {});
assert.deepEqual(result.tasks[0].subtasks, [{ key: "normalized-step", title: "Current step", completed: true, dueDate: "2026-12-04" }]);
assert.ok(reads.some(read => read.index === "by_parentTaskId_and_position" && read.limit === 31));
assert.doesNotMatch(JSON.stringify(result), /Stale embedded|Private step/);

reset();
for (let i = 0; i < 12; i++) tables.tasks.push(task(`task-${i}`, "a", `Task ${i}`, { description: "d".repeat(700) }));
for (let i = 0; i < 55; i++) tables.domains.push({ _id: `domain-${i}`, ownerId: "a", name: `Domain ${i}` });
result = await run("a", {});
assert.equal(result.truncated, true); assert.equal(result.descriptionTruncated, true);
assert.ok(result.tasks.length <= 8); assert.ok(result.domains.length <= 50);
assert.ok(result.tasks.every(row => row.description.length <= 500));
assert.ok(JSON.stringify(result).length <= 14000);

reset();
tables.tasks.push(task("cancelled", "a", "Cancelled", { recurrenceCancelled: true }), task("visible", "a", "Visible"));
result = await run("a", {}); assert.deepEqual(result.tasks.map(row => row.id), ["visible"]);
console.log("PASS: independent workspace lookup auth, owner indexes, title/work/deadline selection, normalized subtasks, bounded/truncated context and zero task writes.");
