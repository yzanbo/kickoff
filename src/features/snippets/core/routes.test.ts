// API のテスト: 定型文（作る・変える・範囲の切り替え・並べ替え・消す・プロジェクトを消した・ゴミ箱に入れたとき）（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Snippet } from "@shared/snippets/types";
import type { BusEvent } from "@shared/foundation/contract";
import { allProjectsScope, projectScope } from "@shared/snippets/snippets";
import { setup } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";

test("定型文: 作る・変える・範囲を切り替える・並べ替える・消す。変えたら範囲ごと知らせる", async () => {
  const { api, project, bus } = setup({ features: ["snippets"] });
  const events: BusEvent[] = [];
  bus.subscribe((e) => events.push(e));

  const common = await api("POST /api/snippets", { body: { scope: allProjectsScope(), label: "  ", text: "テストを流して\n結果を教えて" } });
  assert.equal(common.status, 201);
  // 空白だけの名前は null（本文の 1 行目を見せる）
  assert.equal(common.body.label, null);
  assert.deepEqual(common.body.scope, allProjectsScope());
  // プロジェクトとグループを混ぜて選べる（重なりは除く）
  const work = (await api("POST /api/project-groups", { body: { name: "仕事" } })).body;
  const mine = (await api("POST /api/snippets", { body: { scope: { all_projects: false, project_ids: [project.id, project.id], project_group_ids: [work.id, work.id] }, label: "確認", text: "確認して" } })).body;
  assert.deepEqual(mine.scope, { all_projects: false, project_ids: [project.id], project_group_ids: [work.id] });
  assert.ok(mine.position > common.body.position);
  // 知らせは範囲を書いたあとの 1 回だけ
  const told = events.filter((e) => e.type === "snippet" && e.snippet.id === mine.id);
  assert.equal(told.length, 1);
  assert.deepEqual(told[0]?.type === "snippet" && told[0].snippet.scope, mine.scope);

  // 範囲をすべてのプロジェクトに切り替える（選んだものは消える）・名前を消す
  const patched = await api("PATCH /api/snippets/:snippetId", { params: { snippetId: mine.id }, body: { scope: { all_projects: true, project_ids: [project.id], project_group_ids: [work.id] }, label: null } });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.body.scope, allProjectsScope());
  assert.equal(patched.body.label, null);
  assert.equal(patched.body.text, "確認して");
  // 範囲を書かなければ範囲は変えない
  const renamed = (await api("PATCH /api/snippets/:snippetId", { params: { snippetId: mine.id }, body: { label: "名前" } })).body;
  assert.deepEqual(renamed.scope, allProjectsScope());

  // 並べ替え（書いていないものは後ろに続く）
  const third = (await api("POST /api/snippets", { body: { scope: allProjectsScope(), label: null, text: "3" } })).body;
  const ordered = (await api("PUT /api/snippets/order", { body: { ids: [third.id, common.body.id] } })).body;
  assert.deepEqual(
    ordered.map((s) => s.id),
    [third.id, common.body.id, mine.id],
  );
  assert.deepEqual(
    (await api("GET /api/snippets")).body.map((s: Snippet) => s.id),
    [third.id, common.body.id, mine.id],
  );

  assert.equal((await api("DELETE /api/snippets/:snippetId", { params: { snippetId: third.id } })).status, 204);
  assert.ok(events.some((e) => e.type === "snippet_deleted" && e.id === third.id));
  assert.equal((await api("DELETE /api/snippets/:snippetId", { params: { snippetId: third.id } })).status, 404);
});

test("定型文: 本文が空白だけ・範囲が空・ないプロジェクトは断る。もうないグループは外し、外して空になったら断る", async () => {
  const { api } = setup({ features: ["snippets"] });
  assert.equal((await api("POST /api/snippets", { body: { scope: allProjectsScope(), label: null, text: " \n " } })).status, 400);
  const empty = await api("POST /api/snippets", { body: { scope: { all_projects: false, project_ids: [], project_group_ids: [] }, label: null, text: "a" } });
  assert.equal(empty.status, 400);
  assert.match(JSON.stringify(empty.body), /1 つ以上選んでください/);
  assert.equal((await api("POST /api/snippets", { body: { scope: projectScope(9999), label: null, text: "a" } })).status, 404);
  const [pin, web] = await Promise.all(["Pin", "Web"].map(async (name) => (await api("POST /api/project-groups", { body: { name } })).body.id));
  const inGroups = (...ids: number[]) => ({ all_projects: false, project_ids: [], project_group_ids: ids });
  assert.equal((await api("POST /api/snippets", { body: { scope: inGroups(9999), label: null, text: "a" } })).status, 400);
  const only = (await api("POST /api/snippets", { body: { scope: inGroups(pin, 9999), label: null, text: "a" } })).body;
  assert.deepEqual(only.scope, inGroups(pin));
  // 変えるときは、もうないプロジェクトも外す（外して空なら断る）
  assert.equal((await api("PATCH /api/snippets/:snippetId", { params: { snippetId: only.id }, body: { scope: projectScope(9999) } })).status, 400);
  const kept = await api("PATCH /api/snippets/:snippetId", { params: { snippetId: only.id }, body: { scope: { ...inGroups(pin, 9999, web), project_ids: [9999] } } });
  assert.deepEqual(kept.body.scope, inGroups(pin, web));
});

test("定型文: プロジェクトを消しても定型文は残り、そのプロジェクトだけが範囲から外れる（全部外れたら使うプロジェクトなし）", async () => {
  const { api, store, project } = setup({ features: ["snippets"] });
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const both = (await api("POST /api/snippets", { body: { scope: { all_projects: false, project_ids: [project.id, other.id], project_group_ids: [] }, label: null, text: "a" } })).body;
  const only = (await api("POST /api/snippets", { body: { scope: projectScope(other.id), label: null, text: "b" } })).body;
  store.projects.delete(other.id);
  const listed = (await api("GET /api/snippets")).body as Snippet[];
  assert.deepEqual(
    listed.map((s) => [s.id, s.scope]),
    [
      [both.id, projectScope(project.id)],
      [only.id, { all_projects: false, project_ids: [], project_group_ids: [] }],
    ],
  );
});

test("定型文: ゴミ箱のプロジェクトは範囲に出さず、範囲を変えても残す。範囲がみなゴミ箱のものは一覧から外す", async () => {
  const { api, store, project } = setup({ features: ["snippets"] });
  const other = store.projects.create({ name: "o", repo_path: tempDir(), provider: "claude" });
  const both = (await api("POST /api/snippets", { body: { scope: { all_projects: false, project_ids: [project.id, other.id], project_group_ids: [] }, label: null, text: "a" } })).body;
  const only = (await api("POST /api/snippets", { body: { scope: projectScope(other.id), label: null, text: "b" } })).body;
  store.projects.setTrashed(other.id, new Date().toISOString());
  const listed = (await api("GET /api/snippets")).body as Snippet[];
  assert.deepEqual(
    listed.map((s) => [s.id, s.scope.project_ids]),
    [[both.id, [project.id]]],
  );
  assert.ok(!listed.some((s) => s.id === only.id));
  const pin = (await api("POST /api/project-groups", { body: { name: "Pin" } })).body.id;
  // ゴミ箱のプロジェクトを入れずに送っても範囲から外さず、戻すとまた出る
  await api("PATCH /api/snippets/:snippetId", { params: { snippetId: both.id }, body: { scope: { all_projects: false, project_ids: [project.id], project_group_ids: [pin] } } });
  store.projects.setTrashed(other.id, null);
  const restored = (await api("GET /api/snippets")).body as Snippet[];
  assert.deepEqual(
    restored.map((s) => [s.id, s.scope]),
    [
      [both.id, { all_projects: false, project_ids: [project.id, other.id], project_group_ids: [pin] }],
      [only.id, projectScope(other.id)],
    ],
  );
});
