// チャットを変えるルート（PATCH /api/chats/:id）の決まり: 名前・固定・グループ・アーカイブ（AI の update_chat・archive_chat と同じ決まり）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";

test("PATCH /api/chats/:id: 子チャットはグループに入れられない（400。グループは変わらない）。親のないチャットは入れられる", async () => {
  const { call, api, project, store } = setup({ features: ["chat"] });
  const group = (await api("POST /api/projects/:projectId/groups", { params: { projectId: project.id }, body: { name: "g" } })).body;
  const parent = store.chats.create({ project_id: project.id, provider: "claude", title: "親", status: "completed" });
  const child = store.chats.create({ project_id: project.id, provider: "claude", title: "子", status: "completed", parent_chat_id: parent.id });
  const refused = await call("PATCH", `/api/chats/${child.id}`, { group_id: group.id, title: "変えない" });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /子チャットはグループに入りません/);
  assert.deepEqual([store.chats.get(child.id)?.group_id, store.chats.get(child.id)?.title], [null, "子"]);
  assert.equal((await api("PATCH /api/chats/:chatId", { params: { chatId: child.id }, body: { group_id: null } })).status, 200);
  assert.equal((await api("PATCH /api/chats/:chatId", { params: { chatId: parent.id }, body: { group_id: group.id } })).body.group_id, group.id);
});

test("PATCH /api/chats/:id: アーカイブすると、自分と子孫の固定も外れ、一覧に戻しても固定は戻らない。アーカイブしたままの固定は断る（一覧に戻すのと一緒ならできる）", async () => {
  const { call, project, store } = setup({ features: ["chat"] });
  const parent = store.chats.create({ project_id: project.id, provider: "claude", title: "親", status: "completed" });
  const child = store.chats.create({ project_id: project.id, provider: "claude", title: "子", status: "completed", parent_chat_id: parent.id });
  const pinned = () => [parent.id, child.id].map((id) => store.chats.get(id)?.pinned);
  for (const c of [parent, child]) assert.equal((await call("PATCH", `/api/chats/${c.id}`, { pinned: true })).status, 200);
  assert.deepEqual(pinned(), [true, true]);

  await call("PATCH", `/api/chats/${parent.id}`, { archived: true });
  assert.deepEqual(pinned(), [false, false]);
  const refused = await call("PATCH", `/api/chats/${parent.id}`, { pinned: true });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /アーカイブしたチャットは固定できません/);
  assert.equal((await call("PATCH", `/api/chats/${child.id}`, { pinned: true, archived: true })).status, 409);

  await call("PATCH", `/api/chats/${parent.id}`, { archived: false });
  assert.deepEqual(pinned(), [false, false]);
  await call("PATCH", `/api/chats/${parent.id}`, { archived: true });
  assert.equal((await call("PATCH", `/api/chats/${parent.id}`, { archived: false, pinned: true })).status, 200);
  assert.deepEqual([store.chats.get(parent.id)?.archived_at, ...pinned()], [null, true, false]);
});
