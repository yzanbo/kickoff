import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";

function mk() {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "t", status: "running", model: null });
  return { store, chat };
}

test("アーカイブしたチャットは一覧に出ず、削除すると会話の記録も消える", () => {
  const { store, chat } = mk();
  store.events.add(chat.id, { type: "user", text: "x", message_uuid: "u7" });
  store.chats.archive(chat.id, true);
  assert.equal(store.chats.list().length, 0);
  assert.equal(store.chats.list({ includeArchived: true }).length, 1);
  store.chats.delete(chat.id);
  assert.equal(store.chats.get(chat.id), undefined);
  assert.equal(store.events.list(chat.id).length, 0);
});

test("新しいチャットは、推論の深さを決めていなければ指定しない（null のまま）。使わなくなった列は返さない", () => {
  const { chat } = mk();
  assert.deepEqual({ effort: chat.effort, permission_mode: chat.permission_mode }, { effort: null, permission_mode: "default" });
  for (const key of ["phase", "task_id", "stage"]) assert.equal(key in chat, false, key);
});

test("手動の並び: ゴミ箱に入れたチャットの ID が混ざっていても飛ばして並べ、全部を書いてから、変わったチャットだけを知らせる", () => {
  const told: { id: number; positions: (number | null | undefined)[] }[] = [];
  let ids: number[] = [];
  const store = testStore({
    onChange: (e) => {
      if (e.type === "chat" && ids.length > 0) told.push({ id: e.chat.id, positions: ids.map((id) => store.chats.get(id)?.position) });
    },
  });
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const [a, b, c] = ["a", "b", "c"].map((title) => store.chats.create({ project_id: project.id, provider: "claude", title, status: "completed" }).id);
  store.chats.trash([b], store.trash.add({ id: "item", project_id: project.id, kind: "chat", label: "b", chat_id: b, trashed_at: "2026-12-01T00:00:00Z" }).id);
  ids = [c, b, a];
  assert.deepEqual(store.chats.reorder(project.id, ids).map((x) => x.id), [c, a]);
  assert.deepEqual(told, [c, a].map((id) => ({ id, positions: [0, undefined, 2] })));
});

test("ゴミ箱から戻す: 親が同じプロジェクトに残っていれば子のまま。ゴミ箱にある間に、親も入れた・ほかのプロジェクトへ移したなら、元のプロジェクトの親のないチャットにする", () => {
  const { store, chat } = mk();
  const home = chat.project_id;
  const other = store.projects.create({ name: "o", repo_path: "/tmp/o", provider: "claude" });
  const create = (parent_chat_id: number | null = null) => store.chats.create({ project_id: home, provider: "claude", title: "t", status: "completed", parent_chat_id }).id;
  const trash = (id: number) => store.chats.trash([id], store.trash.add({ id: `item-${id}`, project_id: home, kind: "chat", label: "t", chat_id: id, trashed_at: "2026-12-01T00:00:00Z" }).id);
  /** 子を入れたあと、親に parentGoes をしてから子を戻す。戻った子のプロジェクトと、親の子のままか */
  const restoredAfter = (parentGoes: (parent: number) => void) => {
    const parent = create();
    const child = create(parent);
    trash(child);
    parentGoes(parent);
    return store.chats.untrash(`item-${child}`).map((c) => [c.id === child, c.project_id, c.parent_chat_id === parent ? "子のまま" : c.parent_chat_id]);
  };
  assert.deepEqual(restoredAfter(() => {}), [[true, home, "子のまま"]]);
  assert.deepEqual(restoredAfter((parent) => void trash(parent)), [[true, home, null]]);
  assert.deepEqual(restoredAfter((parent) => void store.chats.write(parent, { project_id: other.id })), [[true, home, null]]);
});
