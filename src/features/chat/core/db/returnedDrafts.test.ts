import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";

function mk() {
  const told: number[] = [];
  const store = testStore({ onChange: (e) => void (e.type === "returned_draft" && told.push(e.draft.id)) });
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "t", status: "completed", model: null });
  const add = (chat_id: number | null) => store.returnedDrafts.add({ project_id: project.id, chat_id, body: { text: "作って", attachments: [], new_chat: null } }).id;
  return { store, chat, told, add };
}

test("ゴミ箱に入れたチャットへ戻す文は、戻すまで一覧にも出さず、受け取らせない。戻したら知らせ直す", () => {
  const { store, chat, told, add } = mk();
  const id = add(chat.id);
  store.trash.add({ id: "t1", trashed_at: "2026-12-01T00:00:00Z", project_id: chat.project_id, kind: "chat", label: "t", chat_id: chat.id, by_chat_id: null, details: { chat_ids: [chat.id] } });
  store.chats.trash([chat.id], "t1");
  assert.deepEqual([store.returnedDrafts.list(), store.returnedDrafts.take(id)], [[], null]);
  store.returnedDrafts.announce([chat.id]);
  assert.deepEqual(told, [id]);
  store.chats.untrash("t1");
  store.returnedDrafts.announce([chat.id]);
  assert.deepEqual([told, store.returnedDrafts.take(id)?.body.text, store.returnedDrafts.take(id)], [[id, id], "作って", null]);
});

test("削除の途中に戻す文は、知らせず受け取らせず、行だけを残す。削除できずに残ったら、終わってから知らせる。画面へ戻すものは待たせない", async () => {
  const { store, chat, told, add } = mk();
  const { returnedDrafts } = store;
  await assert.rejects(
    returnedDrafts.whileRemoving([chat.id], async () => {
      const [held, free] = [add(chat.id), add(null)];
      assert.deepEqual([told, returnedDrafts.list().map((d) => d.id), returnedDrafts.take(held)], [[free], [free], null]);
      throw new Error("作業中です");
    }),
  );
  assert.deepEqual(told.length, 2);
  assert.equal(returnedDrafts.take(told[1] ?? 0)?.chat_id, chat.id);
});
