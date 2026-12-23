// API のテスト: プロジェクトのグループ（作成・名前の変更・並べ替え）と、プロジェクトの所属・位置
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { setup } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";

/** プロジェクト A・B・C（並びは 1・2・3）と、出た知らせの種類 */
function setupGroups() {
  const ctx = setup({ features: ["projects", "chat", "git", "settings", "childChats", "workplaceMove"] });
  const [b, c] = ["B", "C"].map((name) => ctx.store.projects.create({ name, repo_path: tempDir(), provider: "claude" }));
  const events: BusEvent[] = [];
  ctx.bus.subscribe((e) => events.push(e));
  const { api } = ctx;
  return {
    ...ctx,
    a: ctx.project,
    b,
    c,
    events,
    /** 作ったグループの ID */
    group: async (name: string) => (await api("POST /api/project-groups", { body: { name } })).body.id,
    patch: (projectId: number, body: { group_id?: number | null; archived?: boolean; name?: string }) => api("PATCH /api/projects/:projectId", { params: { projectId }, body }),
    /** いまの並び（プロジェクトの ID と所属） */
    order: () => ctx.store.projects.list().map((p) => [p.id, p.group_id]),
  };
}

test("プロジェクトのグループ: 作る・名前を変える・並べ替える。変えるたびに、一覧と位置をまとめて 1 回だけ知らせる", async () => {
  const { api, events } = setupGroups();
  assert.deepEqual((await api("GET /api/project-groups")).body, { groups: [], ungrouped_position: null });
  const work = await api("POST /api/project-groups", { body: { name: " 仕事 " } });
  assert.deepEqual([work.status, work.body.name, work.body.position], [201, "仕事", 1]);
  const home = (await api("POST /api/project-groups", { body: { name: "個人" } })).body;
  // 前後の空白を除いて同じ名前は 409、大文字と小文字の違いは別の名前
  assert.equal((await api("POST /api/project-groups", { body: { name: "仕事 " } })).status, 409);
  assert.equal((await api("PATCH /api/project-groups/:groupId", { params: { groupId: home.id }, body: { name: "仕事" } })).status, 409);
  for (const name of ["  ", "x".repeat(61)]) assert.equal((await api("POST /api/project-groups", { body: { name } })).status, 400);
  const renamed = await api("PATCH /api/project-groups/:groupId", { params: { groupId: home.id }, body: { name: "x".repeat(60) } });
  assert.equal(renamed.body.name.length, 60);
  assert.equal((await api("PATCH /api/project-groups/:groupId", { params: { groupId: 999 }, body: { name: "x" } })).status, 404);

  events.length = 0;
  const ordered = (await api("PUT /api/project-groups/order", { body: { order: [home.id, null, work.body.id] } })).body;
  assert.deepEqual([ordered.groups.map((g) => g.id), ordered.ungrouped_position], [[home.id, work.body.id], 2]);
  assert.deepEqual(events, [{ type: "project_groups", layout: ordered }]);
  assert.equal((await api("PUT /api/project-groups/order", { body: { order: [home.id, work.body.id] } })).status, 400);
  // No Project Group を途中に置いていても、新しいグループはいちばん最後
  assert.equal((await api("POST /api/project-groups", { body: { name: "3 つ目" } })).body.position, 4);
});

test("プロジェクトのグループ: 作ってすぐプロジェクトを入れる。入れられなければ、グループも知らせも残さない", async () => {
  const { api, a, store, events, order, b, c } = setupGroups();
  const group = (await api("POST /api/project-groups", { body: { name: "仕事", project_id: a.id } })).body;
  // 入れたプロジェクトは全体の最後（そのグループの最後）に並ぶ
  assert.deepEqual(order(), [[b.id, null], [c.id, null], [a.id, group.id]]);
  assert.deepEqual(events.map((e) => e.type), ["project_groups", "project"]);
  events.length = 0;
  const common = store.projects.create({ name: "共通のノート", repo_path: tempDir(), provider: "claude", kind: "common" });
  events.length = 0;
  assert.equal((await api("POST /api/project-groups", { body: { name: "だめ", project_id: 999 } })).status, 404);
  assert.equal((await api("POST /api/project-groups", { body: { name: "だめ", project_id: common.id } })).status, 409);
  assert.deepEqual((await api("GET /api/project-groups")).body.groups.map((g) => g.name), ["仕事"]);
  assert.deepEqual(events, []);
});

test("プロジェクトのグループ: 全部消すと、No Project Group の位置も「いつも最後」に戻る", async () => {
  const { api, group } = setupGroups();
  const [work, home] = [await group("仕事"), await group("個人")];
  await api("PUT /api/project-groups/order", { body: { order: [null, work, home] } });
  const remove = (groupId: number) => api("DELETE /api/project-groups/:groupId", { params: { groupId }, body: { choices: {} } });
  await remove(work);
  assert.equal((await api("GET /api/project-groups")).body.ungrouped_position, 1);
  await remove(home);
  assert.deepEqual((await api("GET /api/project-groups")).body, { groups: [], ungrouped_position: null });
});

test("プロジェクトの所属: 変えると入れた先の最後に並び、同じグループなら動かない。共通は 409、ないグループは 404", async () => {
  const { a, b, c, group, patch, order, store } = setupGroups();
  const work = await group("仕事");
  assert.equal((await patch(a.id, { group_id: work })).body.group_id, work);
  assert.deepEqual(order(), [[b.id, null], [c.id, null], [a.id, work]]);
  await patch(b.id, { group_id: null, name: "b" });
  assert.deepEqual(order(), [[b.id, null], [c.id, null], [a.id, work]]);
  assert.equal((await patch(b.id, { group_id: 999, name: "変えない" })).status, 404);
  assert.equal(store.projects.get(b.id)?.name, "b");
  const common = store.projects.create({ name: "共通のノート", repo_path: tempDir(), provider: "claude", kind: "common" });
  assert.equal((await patch(common.id, { group_id: work })).status, 409);
});

test("アーカイブから戻すと、所属はそのままで、並びの最後に出す", async () => {
  const { a, b, c, group, patch, order } = setupGroups();
  const work = await group("仕事");
  for (const p of [a, b, c]) await patch(p.id, { group_id: work });
  await patch(a.id, { archived: true });
  // しまっていないプロジェクトの「戻す」では動かさない
  await patch(b.id, { archived: false });
  assert.deepEqual(order(), [[a.id, work], [b.id, work], [c.id, work]]);
  await patch(a.id, { archived: false });
  assert.deepEqual(order(), [[b.id, work], [c.id, work], [a.id, work]]);
});

test("プロジェクトの並べ替え: moved の所属と並びを一緒に書く。途中で断ったら、どちらも変えず知らせない", async () => {
  const { api, a, b, c, group, order, events } = setupGroups();
  const work = await group("仕事");
  const moved = await api("PUT /api/projects/order", { body: { ids: [c.id, a.id, b.id], moved: { id: c.id, group_id: work } } });
  assert.deepEqual(moved.body.map((p) => [p.id, p.group_id]), [[c.id, work], [a.id, null], [b.id, null]]);
  events.length = 0;
  const refuse = async (body: { ids: number[]; moved: { id: number; group_id: number | null } }) => (await api("PUT /api/projects/order", { body })).status;
  assert.equal(await refuse({ ids: [a.id, b.id, c.id], moved: { id: a.id, group_id: 999 } }), 404);
  assert.equal(await refuse({ ids: [a.id, b.id, c.id], moved: { id: 999, group_id: work } }), 404);
  assert.deepEqual([order(), events], [[[c.id, work], [a.id, null], [b.id, null]], []]);
});

test("新しいプロジェクト・取り込み: グループに入れて作る。ないグループなら、フォルダを作る前に 404", async () => {
  const { api, group } = setupGroups();
  const work = await group("仕事");
  const parent = tempDir();
  const created = await api("POST /api/projects", { body: { name: "N", parent_dir: parent, folder_name: "n", group_id: work } });
  assert.equal(created.body.group_id, work);
  assert.equal((await api("POST /api/projects/import", { body: { path: tempDir(), name: "I", group_id: work } })).body.group_id, work);
  assert.equal((await api("POST /api/projects/import", { body: { path: tempDir(), name: "J" } })).body.group_id, null);
  assert.equal((await api("POST /api/projects", { body: { name: "X", parent_dir: parent, folder_name: "x", group_id: 999 } })).status, 404);
  assert.equal(fs.existsSync(path.join(parent, "x")), false);
});

test("タグの並び順の引き継ぎ: 移行のあとの 1 回だけ当てて知らせ、受け取ったあと・利用者が並べたあとは何もしない", async () => {
  const { api, store, group, events } = setupGroups();
  const ids = [await group("仕事"), await group("個人"), await group("趣味")];
  const pending = (on: number) => store.db.prepare("UPDATE project_group_layout SET tag_order_pending = ?").run(on);
  const send = (order: number[]) => api("POST /api/project-groups/legacy-order", { body: { order } });
  const names = async () => (await api("GET /api/project-groups")).body.groups.map((g) => g.name);
  events.length = 0;
  // タグのなかった DB では待っていない
  assert.equal((await send([ids[2], ids[0], ids[1]])).status, 204);
  assert.deepEqual([await names(), events], [["仕事", "個人", "趣味"], []]);
  pending(1);
  await send([ids[2], 999, ids[0]]);
  assert.deepEqual([await names(), events.map((e) => e.type)], [["趣味", "仕事", "個人"], ["project_groups"]]);
  await send(ids);
  assert.deepEqual(await names(), ["趣味", "仕事", "個人"]);
  // 先に利用者が並べたら、あとから届いた順は使わない
  pending(1);
  await api("PUT /api/project-groups/order", { body: { order: [ids[1], null, ids[0], ids[2]] } });
  await send(ids);
  assert.deepEqual(await names(), ["個人", "仕事", "趣味"]);
});
