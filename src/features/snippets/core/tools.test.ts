// 定型文の編集欄を開くツール（add_snippet）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { SnippetFormRequest } from "@shared/snippets/types";
import { allProjectsScope, projectScope } from "@shared/snippets/snippets";
import { testStore } from "@/app/core/testing/testStore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { callDef, testTurn } from "@/foundation/core/testing/toolCalls";
import { snippetToolGroup } from "./tools";

function setupTool() {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  const other = store.projects.create({ name: "ブログ", repo_path: tempDir(), provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "作業", status: "completed" });
  const groups = [{ id: 7, name: "仕事", position: 1, created_at: "" }];
  const published: BusEvent[] = [];
  const [tool] = snippetToolGroup({ chatOf: (id) => store.chats.get(id), projects: () => store.projects.list(), projectGroups: () => groups, publish: (e) => published.push(e) }).open(testTurn({ chatId: chat.id }))!;
  const addSnippet = (args: Record<string, unknown>) => callDef(tool, args, testTurn({ chatId: chat.id }));
  const requests = (): SnippetFormRequest[] => published.flatMap((e) => (e.type === "snippet_form" ? [e.request] : []));
  return { store, project, other, groups, addSnippet, requests };
}

test("add_snippet: 保存せず、名前・本文・範囲を入れた編集欄を開くよう画面に頼む（範囲を省けばこのプロジェクトだけ）", async () => {
  const { store, project, addSnippet, requests } = setupTool();
  assert.match(await addSnippet({ text: "テストを流して", label: "テスト" }), /まだ保存していません/);
  await addSnippet({ text: "  型を確かめて\n二行目  " });
  assert.deepEqual(requests(), [
    { project_id: project.id, label: "テスト", text: "テストを流して", scope: projectScope(project.id) },
    { project_id: project.id, label: null, text: "型を確かめて\n二行目", scope: projectScope(project.id) },
  ]);
  // 定型文はまだ作らない（追加を押すのは利用者）
  assert.deepEqual(store.snippets.list(), []);
});

test("add_snippet: すべて・プロジェクトの名前か ID・グループの名前で範囲を選べる。ないプロジェクト・ないグループ・すべてと選んだものの両方・空は断る", async () => {
  const { project, other, groups, addSnippet, requests } = setupTool();
  await addSnippet({ text: "a", all_projects: true });
  await addSnippet({ text: "b", projects: ["ブログ", project.id], project_groups: [" 仕事 "] });
  assert.deepEqual(
    requests().map((r) => r.scope),
    [allProjectsScope(), { all_projects: false, project_ids: [other.id, project.id], project_group_ids: [7] }],
  );
  await assert.rejects(addSnippet({ text: "c", projects: ["ない"] }), /プロジェクト「ない」が見つかりません.*「ブログ」/);
  await assert.rejects(addSnippet({ text: "c", all_projects: true, project_groups: ["仕事"] }), /all_projects/);
  await assert.rejects(addSnippet({ text: "c", project_groups: ["ない"] }), /プロジェクトのグループ「ない」が見つかりません.*「仕事」/);
  groups.length = 0;
  await assert.rejects(addSnippet({ text: "c", project_groups: ["仕事"] }), /グループはまだありません/);
  await assert.rejects(addSnippet({ text: "   " }), /空です/);
  await assert.rejects(addSnippet({ text: "a", label: "あ".repeat(41) }), /40 文字まで/);
});
