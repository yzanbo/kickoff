// 一覧の操作（list-shared-actions）と並べ替えの保存（reorder-through-save）の見張りを、本物の決まりで流す。
// すり抜けると、片方の画面だけの直し忘れと「保存に失敗しても何も出ない」が戻るので、止める書き方と止めない書き方を並べて見る
import assert from "node:assert/strict";
import { test } from "vitest";
import { checkPatterns } from "./content.mjs";
import { UI_PATTERNS } from "./uiPatterns.mjs";

const layers = { renderer: ["src/features/*/ui/**"] };
/** 決まり name が、file に書いた source を止めるか（例外は外して見る） */
function stopsBy(name) {
  const { allow: _, ...rule } = UI_PATTERNS.find((r) => r.name === name);
  return (file, source) => checkPatterns(new Map([[file, source]]), { layers, patterns: [rule] }).length > 0;
}

test("list-shared-actions: サイドバーとボードから、コアの API を名前で呼んでも、パスを直に書いても止まる", () => {
  const stops = stopsBy("list-shared-actions");
  for (const source of [
    'import { groupsApi } from "@/features/groups/ui";',
    "void chatsApi.setChatGroup(chat.id, groupId);",
    'request("PUT", "/api/projects/order", { ids });',
    'request("DELETE", `/api/groups/${groupId}`);',
  ]) {
    for (const file of ["src/features/sidebar/ui/useGroupSections.ts", "src/features/board/ui/ProjectGroupColumns.tsx"]) assert.ok(stops(file, source), `${file}: ${source}`);
  }
});

test("list-shared-actions: 共通の操作を使う・失敗の種類を見分ける・文書に名前を書く・ほかの機能の画面から呼ぶなら止まらない", () => {
  const stops = stopsBy("list-shared-actions");
  assert.ok(!stops("src/features/sidebar/ui/useGroupSections.ts", "saveGroupOrder(projectId, move, run);"));
  assert.ok(!stops("src/features/board/ui/ProjectGroupColumns.tsx", "if (e instanceof ApiError) return e.message;"));
  assert.ok(!stops("src/features/board/ui/AGENTS.md", "グループは `groupsApi` でなく `createGroup` を通す"));
  assert.ok(!stops("src/features/chatPanel/ui/clusters/TabClusterHead.tsx", "void groupsApi.createGroup(projectId, body);"));
});

test("reorder-through-save: 並べ替えの API は、名前で呼んでも、パスを直に書いても止まる", () => {
  const stops = stopsBy("reorder-through-save");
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
  const stops = stopsBy("reorder-through-save");
  assert.ok(!stops("src/features/sidebar/ui/useGroupSections.ts", "saveGroupOrder(projectId, move, run);"));
  assert.ok(!stops("src/features/projects/ui/useVisibleProjects.ts", 'import { sidebarOrder } from "@shared/projects/order";'));
  assert.ok(!stops("src/features/projects/ui/groups/AGENTS.md", "保存は `reorderProjects`（`PUT /api/projects/order`）"));
});
