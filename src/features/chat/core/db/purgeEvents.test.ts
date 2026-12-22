import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { purgeEventBatch } from "./purgeEvents";

function mk() {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const create = () => store.chats.create({ project_id: project.id, provider: "claude", title: "t", status: "completed" }).id;
  const add = (chat: number, text: string) => store.events.add(chat, { type: "text", text }).id;
  return { store, create, add };
}

test("purgeEventBatch: 新しい方から数の上限まで消し、残っていれば true。ほかのチャットの記録には触れない", () => {
  const { store, create, add } = mk();
  const [chat, other] = [create(), create()];
  for (let i = 0; i < 5; i++) add(i % 2 ? chat : other, `あ${i}`);
  for (let i = 0; i < 3; i++) add(chat, `い${i}`);
  const count = (id: number) => store.events.list(id).length;
  assert.equal(purgeEventBatch(store.db, chat, { rows: 2, chars: 1e6 }), true);
  assert.deepEqual([count(chat), count(other)], [3, 3]);
  assert.equal(purgeEventBatch(store.db, chat, { rows: 10, chars: 1e6 }), false);
  assert.deepEqual([count(chat), count(other)], [0, 3]);
  assert.equal(purgeEventBatch(store.db, chat), false);
});

test("purgeEventBatch: 大きさの上限で区切り、1 つで上限を超える記録も必ず 1 つは消す（止まらずに終わる）", () => {
  const { store, create, add } = mk();
  const chat = create();
  for (const size of [50, 5000, 50, 50]) add(chat, "x".repeat(size));
  const left: number[] = [];
  let more = true;
  while (more) {
    more = purgeEventBatch(store.db, chat, { rows: 100, chars: 1000 });
    left.push(store.events.list(chat).length);
  }
  assert.deepEqual(left, [2, 1, 0]);
});

test("purgeEventBatch: 消す記録を選ぶのに、本文の表を読まない（索引だけで決める）", () => {
  const { store } = mk();
  const plan = store.db.prepare("EXPLAIN QUERY PLAN SELECT id, length(data) AS chars FROM chat_events WHERE chat_id = ? ORDER BY id DESC LIMIT ?").all(1, 200) as { detail: string }[];
  assert.match(plan.map((r) => r.detail).join("\n"), /USING COVERING INDEX idx_chat_events_meta/);
  assert.doesNotMatch(plan.map((r) => r.detail).join("\n"), /TEMP B-TREE/);
});
