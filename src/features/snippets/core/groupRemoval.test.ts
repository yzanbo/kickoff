// API のテスト: プロジェクトのグループを消すときの定型文の扱い（使い続ける・一緒に消す）と、消したあとの知らせ
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { SnippetGroupRemoval } from "@shared/snippets/types";
import { projectScope } from "@shared/snippets/snippets";
import { setup } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";

/** グループ「仕事」にプロジェクト A・B が入り、グループ「個人」は空 */
async function setupGroups() {
  const ctx = setup({ features: ["snippets"] });
  const { api, store, project: a } = ctx;
  const b = store.projects.create({ name: "B", repo_path: tempDir(), provider: "claude" });
  const group = async (name: string) => (await api("POST /api/project-groups", { body: { name } })).body.id;
  const [work, home] = [await group("仕事"), await group("個人")];
  for (const id of [a.id, b.id]) store.projects.update(id, { group_id: work });
  const events: BusEvent[] = [];
  ctx.bus.subscribe((e) => events.push(e));
  return {
    ...ctx,
    a,
    b,
    work,
    home,
    events,
    trash: (id: number, on: boolean) => store.projects.setTrashed(id, on ? "2026-01-01T00:00:00.000Z" : null),
    snippet: async (text: string, project_group_ids: number[], project_ids: number[] = []) => (await api("POST /api/snippets", { body: { scope: { all_projects: false, project_ids, project_group_ids }, label: null, text } })).body.id,
    remove: (groupId: number, snippets?: SnippetGroupRemoval) => api("DELETE /api/project-groups/:groupId", { params: { groupId }, body: { choices: snippets ? { snippets } : {} } }),
    scopes: async () => Object.fromEntries((await api("GET /api/snippets")).body.map((s) => [s.text, s.scope])),
    groupIds: async () => (await api("GET /api/project-groups")).body.groups.map((g) => g.id),
  };
}

const groupsScope = (...ids: number[]) => ({ all_projects: false, project_ids: [], project_group_ids: ids });

test("使い続ける: グループの代わりに、入っているプロジェクトを範囲に足す（もうあるものは重ねない）。送らなくても同じ", async () => {
  const { a, b, work, home, snippet, remove, scopes, groupIds, store, events } = await setupGroups();
  await snippet("だけ", [work]);
  await snippet("ほかでも", [work, home], [b.id]);
  await snippet("別", [home]);
  events.length = 0;
  assert.equal((await remove(work)).status, 204);
  assert.deepEqual(await scopes(), {
    だけ: { all_projects: false, project_ids: [a.id, b.id], project_group_ids: [] },
    ほかでも: { all_projects: false, project_ids: [b.id, a.id], project_group_ids: [home] },
    別: groupsScope(home),
  });
  assert.deepEqual(await groupIds(), [home]);
  assert.deepEqual(store.projects.list().map((p) => [p.id, p.group_id]), [[a.id, null], [b.id, null]]);
  // 確定してからまとめて知らせる（範囲の変わった定型文 → 外れたプロジェクト → グループの一覧）
  assert.deepEqual(events.map((e) => e.type), ["snippet", "snippet", "project", "project", "project_groups"]);
});

test("一緒に消す: このグループだけで使う定型文を消し、ほかでも使うものはグループだけを外す", async () => {
  const { api, b, work, home, snippet, remove, scopes, events } = await setupGroups();
  const inGroup = (groupId: number) => api("GET /api/snippets/in-group/:groupId", { params: { groupId } });
  const only = await snippet("だけ", [work]);
  const shared = await snippet("ほかでも", [work, home]);
  // ゴミ箱のプロジェクトも「ほかの範囲」に数える
  const kept = await snippet("戻したら使う", [work], [b.id]);
  assert.deepEqual((await inGroup(work)).body, [
    { id: only, name: "だけ", shared: false },
    { id: shared, name: "ほかでも", shared: true },
    { id: kept, name: "戻したら使う", shared: true },
  ]);
  events.length = 0;
  assert.equal((await remove(work, { kind: "delete", seen: [only] })).status, 204);
  assert.deepEqual(await scopes(), { ほかでも: groupsScope(home), 戻したら使う: projectScope(b.id) });
  assert.ok(events.some((e) => e.type === "snippet_deleted" && e.id === only));
  assert.equal((await inGroup(work)).status, 404);
});

test("確かめに出していない定型文を消すことになれば 409。グループ・所属・定型文はどれも変わらず、知らせもない", async () => {
  const { work, home, snippet, remove, scopes, groupIds, store, events, a, b } = await setupGroups();
  const seen = await snippet("見せた", [work]);
  await snippet("あとから", [work]);
  events.length = 0;
  assert.equal((await remove(work, { kind: "delete", seen: [seen] })).status, 409);
  assert.deepEqual(await scopes(), { 見せた: groupsScope(work), あとから: groupsScope(work) });
  assert.deepEqual(await groupIds(), [work, home]);
  assert.deepEqual(store.projects.list().map((p) => [p.id, p.group_id]), [[a.id, work], [b.id, work]]);
  assert.deepEqual(events, []);
});

test("消さないと見せた定型文が、確かめの間にこのグループだけのものになっていたら 409 で、消さない", async () => {
  const { api, work, home, snippet, remove, scopes } = await setupGroups();
  const only = await snippet("だけ", [work]);
  const shared = await snippet("ほかでも", [work, home]);
  await api("PATCH /api/snippets/:snippetId", { params: { snippetId: shared }, body: { scope: groupsScope(work) } });
  assert.equal((await remove(work, { kind: "delete", seen: [only] })).status, 409);
  assert.deepEqual(await scopes(), { だけ: groupsScope(work), ほかでも: groupsScope(work) });
});

test("範囲を付け替えたあとで失敗したら、範囲・所属・グループをどれも元に戻し、知らせない", async () => {
  const { a, b, work, home, snippet, remove, scopes, groupIds, store, events } = await setupGroups();
  await snippet("だけ", [work]);
  store.db.exec("CREATE TRIGGER refuse_group_delete BEFORE DELETE ON project_groups BEGIN SELECT RAISE(ABORT, 'テスト用の失敗'); END");
  events.length = 0;
  assert.equal((await remove(work)).status, 500);
  assert.deepEqual(await scopes(), { だけ: groupsScope(work) });
  assert.deepEqual(await groupIds(), [work, home]);
  assert.deepEqual(store.projects.list().map((p) => [p.id, p.group_id]), [[a.id, work], [b.id, work]]);
  assert.deepEqual(events, []);
});

test("ゴミ箱のプロジェクト: ほかに入っているものがあれば一緒に範囲へ足し、ゴミ箱だけなら足さずに残す。プロジェクトとしては知らせない", async () => {
  const { a, b, work, home, snippet, remove, scopes, trash, store, events } = await setupGroups();
  store.projects.update(b.id, { group_id: home });
  const c = store.projects.create({ name: "C", repo_path: tempDir(), provider: "claude", group_id: work });
  await snippet("仕事", [work]);
  await snippet("個人", [home]);
  for (const id of [b.id, c.id]) trash(id, true);
  events.length = 0;
  await remove(work);
  await remove(home);
  assert.deepEqual(events.flatMap((e) => (e.type === "project" ? [e.project.id] : [])), [a.id]);
  // ゴミ箱のプロジェクトだけが入っていたグループは空と同じ（使うプロジェクトなしで残す）
  assert.deepEqual(await scopes(), { 仕事: projectScope(a.id), 個人: groupsScope() });
  for (const id of [b.id, c.id]) trash(id, false);
  assert.deepEqual((await scopes())["仕事"].project_ids, [a.id, c.id]);
  assert.deepEqual([store.projects.get(b.id)?.group_id, store.projects.get(c.id)?.group_id], [null, null]);
});

test("グループを外して範囲がゴミ箱のプロジェクトだけになった定型文は、消えたと知らせる（戻すとまた出る）", async () => {
  const { b, home, snippet, remove, scopes, trash, events } = await setupGroups();
  const id = await snippet("隠れる", [home], [b.id]);
  trash(b.id, true);
  events.length = 0;
  await remove(home);
  assert.deepEqual(events.map((e) => e.type), ["snippet_deleted", "project_groups"]);
  assert.ok(events.some((e) => e.type === "snippet_deleted" && e.id === id));
  trash(b.id, false);
  assert.deepEqual(await scopes(), { 隠れる: projectScope(b.id) });
});

test("登録のない選択・形の違う値は 400 で、グループは消えない。ないグループは 404", async () => {
  const { api, work, home, remove, groupIds } = await setupGroups();
  for (const choices of [{ unknown: 1 }, { snippets: { kind: "delete" } }, { snippets: "keep" }]) {
    assert.equal((await api("DELETE /api/project-groups/:groupId", { params: { groupId: work }, body: { choices } })).status, 400);
  }
  assert.deepEqual(await groupIds(), [work, home]);
  assert.equal((await remove(999)).status, 404);
});
