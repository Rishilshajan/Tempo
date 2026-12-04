import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

// Frontend source only: dependencies, generated Convex files and build output
// are not application UI modules and are not part of this size contract.
async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(file));
    else if (/\.(?:ts|tsx|css)$/.test(file)) files.push(file);
  }
  return files;
}

const files = await sourceFiles("src");
const oversized = [];
for (const file of files) {
  const source = await readFile(file, "utf8");
  const lines = source.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").length;
  if (lines >= 500) oversized.push(`${file}: ${lines} lines`);
}
assert.deepEqual(oversized, [], `UI source files must remain below 500 lines:\n${oversized.join("\n")}`);

// These existing sections must remain query-free. Their owners provide data
// and actions, so desktop/mobile composition cannot accidentally double fetch.
for (const file of [
  "day-command-center.tsx", "day-heading.tsx", "day-focus.tsx",
  "day-task-panel.tsx", "day-task-row.tsx", "day-timeline.tsx",
]) {
  const source = await readFile(path.join("src/components/today", file), "utf8");
  assert.doesNotMatch(source, /\b(?:useQuery|usePaginatedQuery|useMutation)\s*\(/, `${file} must receive data/actions from its owner`);
}
for (const file of [
  "my-tasks-board.tsx", "board-cards.tsx", "my-tasks-calendar.tsx",
  "task-metadata-pills.tsx",
]) {
  const source = await readFile(path.join("src/components/tasks", file), "utf8");
  assert.match(source, /TEMPO-004/, `${file} must identify its My Tasks ownership`);
  assert.doesNotMatch(source, /\b(?:useQuery|usePaginatedQuery|useMutation)\s*\(/, `${file} must receive data/actions from its owner`);
}
// TEMPO-007 keeps data/state hooks out of the rendering components.
for (const file of [
  "task-detail-sheet.tsx", "task-detail-workspace.tsx", "detail-summary.tsx",
  "detail-subtasks.tsx", "detail-threads.tsx", "thread-tasks.tsx",
  "thread-relationships.tsx", "detail-activity.tsx", "detail-notes.tsx",
  "detail-shared.tsx", "description-preview.tsx",
]) {
  const source = await readFile(path.join("src/components/tasks", file), "utf8");
  assert.match(source, /TEMPO-007/, `${file} must identify task detail ownership`);
  assert.doesNotMatch(source, /\b(?:useState|useEffect|useRef|useId|useQuery|usePaginatedQuery|useMutation)\s*\(/, `${file} must delegate state/data to its hook`);
  assert.doesNotMatch(source, /\b(?:z|v)\.object\s*\(/, `${file} must reuse shared validation`);
}
for (const file of ["notifications/notification-settings.tsx", "notifications/push-delivery.tsx", "domains/domain-settings.tsx"]) {
  const source = await readFile(path.join("src/components", file), "utf8");
  assert.match(source, /TEMPO-008/, `${file} must identify Settings ownership`);
  assert.doesNotMatch(source, /\b(?:useState|useEffect|useRef|useQuery|usePaginatedQuery|useMutation)\s*\(/, `${file} must delegate state/data to its hook`);
  assert.match(source, /components\/ui\/button/, `${file} must reuse the global Button`);
}
console.log(`PASS: ${files.length} frontend source files are below 500 lines; Today, My Tasks, Task Details and Settings preserve their data/action owners.`);
// TEMPO-009: rendering never imports the provider SDK or issues raw data/actions.
for (const file of ["ai-assistant-sheet.tsx", "ai-proposal-preview.tsx", "ai-review-sheet.tsx"]) {
  const aiPresentation = await readFile(`src/components/ai/${file}`, "utf8");
  assert.match(aiPresentation, /TEMPO-009/);
  assert.doesNotMatch(aiPresentation, /\b(?:useState|useEffect|useRef|useQuery|useAction|useMutation)\s*\(/);
  assert.doesNotMatch(aiPresentation, /@ai-sdk|@convex-dev\/agent|dangerouslySetInnerHTML/);
}
