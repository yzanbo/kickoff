// 並べ替えの保存の見張り（reorder-through-save）を、本物の決まりで流す。すり抜けると「保存に失敗しても何も出ない」が戻るので、書き方ごとに見る
import assert from "node:assert/strict";
import { test } from "vitest";
import { checkPatterns } from "./content.mjs";
import { UI_PATTERNS } from "./uiPatterns.mjs";

const { allow: _, ...rule } = UI_PATTERNS.find((r) => r.name === "reorder-through-save");
const layers = { renderer: ["src/features/*/ui/**"] };
/** file に source を書いたときに止まるか（例外は外して見る） */
const stops = (file, source) => checkPatterns(new Map([[file, source]]), { layers, patterns: [rule] }).length > 0;

test("reorder-through-save: 並べ替えの API は、名前で呼んでも、パスを直に書いても止まる", () => {
  for (const source of [
    "void groupsApi.reorderGroups(projectId, ids);",
    'request("PUT", `/api/projects/${projectId}/groups/order`, { ids });',
    'request("PUT", `/api/projects/${projectId}/chats/order`, { ids });',
    'request("PUT", "/api/projects/order", body);',
    'projectGroupsApi("PUT /api/project-groups/order", { body: { order } });',
  ]) {
    assert.ok(stops("src/features/chatPanel/ui/clusters/useClusterReorder.ts", source), source);
  }
});

test("reorder-through-save: 保存の関数を使う・並びの計算を読む・文書に名前を書くだけなら止まらない", () => {
  assert.ok(!stops("src/features/sidebar/ui/useGroupSections.ts", "saveGroupOrder(projectId, move, run);"));
  assert.ok(!stops("src/features/projects/ui/useVisibleProjects.ts", 'import { sidebarOrder } from "@shared/projects/order";'));
  assert.ok(!stops("src/features/projects/ui/groups/AGENTS.md", "保存は `reorderProjects`（`PUT /api/projects/order`）"));
});
