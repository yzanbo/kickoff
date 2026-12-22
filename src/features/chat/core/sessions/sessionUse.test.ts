import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore, type TestStores } from "@/app/core/testing/testStore";
import { awaitingSessionIds } from "@/features/trash/core/index";
import { heldSessionIds, type SessionHolders, type SessionUseView } from "./sessionUse";

const AT = "2026-12-01T00:00:00.000Z";

const holdersOf = (store: TestStores): SessionHolders => ({ remembered: store.chatProviderSessions.remembered, awaiting: (ids, db = store.db) => awaitingSessionIds(db, ids) });

/** 会話 "s" を 1 つの持ち主だけが持ち、"s" は "src" を写したもの */
function held(view: SessionUseView, own: (store: TestStores, chat: { id: number; project_id: number }) => void): string[] {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/work/p", provider: "codex" });
  const chat = store.chats.create({ project_id: project.id, title: "c", provider: "codex", status: "completed" });
  store.sessionSources.add("s", { source_id: "src", source_provider: "codex", source_cwd: "/work/p" });
  own(store, chat);
  return [...heldSessionIds(store.db, ["s", "src", "other"], holdersOf(store), view)].sort();
}

const trashRow = (store: TestStores, projectId: number) =>
  store.trash.add({ id: "t1", project_id: projectId, kind: "session", label: "会話記録", trashed_at: AT, details: { session_id: "s", provider: "codex", cwd: "/work/p" } });

test("使っているか: チャット・記録・ゴミ箱のチャット・離れた AI の覚え・戻した会話は、その会話と写し元の両方を守る（自分の DB も、ほかの Kickoff の DB も）", () => {
  const owners: Record<string, Parameters<typeof held>[1]> = {
    チャットのいまの会話: (store, chat) => store.chats.update(chat.id, { session_id: "s" }),
    記録の始まり: (store, chat) => void store.events.add(chat.id, { type: "init", session_id: "s" }),
    記録の終わり: (store, chat) => void store.events.add(chat.id, { type: "result", status: "completed", session_id: "s" }),
    ゴミ箱のチャット: (store, chat) => {
      store.chats.update(chat.id, { session_id: "s" });
      store.chats.trash([chat.id], "t9");
    },
    離れた_AI_の覚え: (store, chat) => store.chatProviderSessions.save(chat.id, "codex", "s", null),
    戻した会話: (store) => store.restoredSessions.add("s", "codex", AT),
  };
  for (const [name, own] of Object.entries(owners)) for (const view of ["own", "sibling"] as const) assert.deepEqual(held(view, own), ["s", "src"], `${name}（${view}）`);
});

test("使っているか: ゴミ箱の行で待つ会話は、自分の DB では写し元だけを守り（行が自分自身を守ると消えない）、ほかの Kickoff の DB では会話も守る", () => {
  assert.deepEqual(held("own", (store, chat) => void trashRow(store, chat.project_id)), ["src"]);
  assert.deepEqual(held("sibling", (store, chat) => void trashRow(store, chat.project_id)), ["s", "src"]);
});

test("使っているか: だれも持っていない会話と、その写し元・ToDo の印だけが指す会話は使っていない", () => {
  assert.deepEqual(held("own", () => {}), []);
  assert.deepEqual(held("own", (store, chat) => void store.events.add(chat.id, { type: "todo_snapshot", session_id: "s", items: [] })), []);
});

test("使っているか: 写し元の表がまだない DB では、記録と親子のつながりから割り出して、子が頼る会話を守る", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/work/p", provider: "codex" });
  const parent = store.chats.create({ project_id: project.id, title: "親", provider: "codex", status: "completed" });
  const child = store.chats.create({ project_id: project.id, title: "子", provider: "codex", status: "completed", parent_chat_id: parent.id });
  store.events.add(parent.id, { type: "init", session_id: "p1" });
  store.chats.update(child.id, { session_id: "c1" });
  // 親のいまの会話は p1 から替わっているが、子は p1 を写したかもしれない
  store.db.exec("DROP TABLE session_sources; DROP TABLE restored_sessions; DELETE FROM chat_events WHERE type = 'never'");
  assert.deepEqual([...heldSessionIds(store.db, ["p1", "c1", "x"], holdersOf(store), "sibling")].sort(), ["c1", "p1"]);
});

test("使っているか: 候補が多くても分けて調べ、写している最中の会話も守る（写し終えたら外す）", async () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/work/p", provider: "codex" });
  const chat = store.chats.create({ project_id: project.id, title: "c", provider: "codex", status: "completed" });
  store.chats.update(chat.id, { session_id: "id-1234" });
  const many = Array.from({ length: 1300 }, (_, i) => `id-${i}`);
  assert.deepEqual([...store.sessionUse.held(many)], ["id-1234"]);

  store.sessionSources.add("id-5", { source_id: "id-6", source_provider: "codex", source_cwd: "/work/p" });
  await store.sessionUse.whileCopying("id-5", async () => {
    // 同じ会話を 2 つの子が同時に写していても、最後の 1 つが終わるまで守る
    await store.sessionUse.whileCopying("id-5", async () => {});
    assert.deepEqual([...store.sessionUse.held(["id-5", "id-6"])].sort(), ["id-5", "id-6"]);
  });
  assert.equal(store.sessionUse.isHeld("id-5"), false);
  await assert.rejects(store.sessionUse.whileCopying("id-5", () => Promise.reject(new Error("写せない"))));
  assert.equal(store.sessionUse.isHeld("id-5"), false);
});
