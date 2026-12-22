import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";

function mk() {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const create = (parent_chat_id: number | null = null) => store.chats.create({ project_id: project.id, provider: "claude", title: "t", status: "completed", parent_chat_id }).id;
  return { store, project, create, kept: () => [...store.chats.keptFrom().keys()].sort((a, b) => a - b) };
}

test("kept_from: アーカイブから戻した・固定を外した・ゴミ箱から戻したチャットに付き、しまう・固定する・固定のないものを外すでは付かない", () => {
  const { store, project, create, kept } = mk();
  const parent = create();
  const child = create(parent);
  const pinned = create();
  store.chats.archive(parent, true);
  store.chats.setPinned(pinned, true);
  store.chats.setPinned(create(), false);
  assert.deepEqual(kept(), []);
  // 親と一緒に戻る子も、親と同じ日から数える
  store.chats.archive(parent, false);
  assert.deepEqual(kept(), [parent, child]);
  store.chats.setPinned(pinned, false);
  assert.deepEqual(kept(), [parent, child, pinned]);

  const trashed = create();
  store.trash.add({ id: "t", project_id: project.id, kind: "chat", label: "t", trashed_at: "2026-12-01T00:00:00.000Z" });
  store.chats.trash([trashed, pinned], "t");
  assert.deepEqual(kept(), [parent, child]);
  store.chats.untrash("t");
  assert.deepEqual(kept(), [parent, child, pinned, trashed]);
});

test("keep: 渡した時刻から数え直し、最後に動いた時刻は進めない。画面に返すチャットには出さない", () => {
  const { store, create } = mk();
  const id = create();
  const before = store.chats.get(id);
  store.chats.keep([id, 9999], "2026-12-23T00:00:00.000Z");
  assert.deepEqual([...store.chats.keptFrom()], [[id, "2026-12-23T00:00:00.000Z"]]);
  assert.deepEqual(store.chats.get(id), before);
});
