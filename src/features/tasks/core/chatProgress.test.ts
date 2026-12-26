// チャットに添える進みを決める所（chatProgress.ts）: 付けるチャットと深さ・付けない条件・読めなかったとき。店は偽物で、読んだ回数を数える
import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import { createChatProgress, type ChatProgressDeps } from "./chatProgress";
import { makeTaskRow } from "./testing";

/** 親 5 → 子 6 → 孫 7（どれもタスク 1 につながる）。countOf はステップの数の読み方 */
function setup({ chats = [makeChat(5), makeChat(6, { parent_chat_id: 5 }), makeChat(7, { parent_chat_id: 6 })], taskIdOf = () => 1, fails = false }: { chats?: Chat[]; taskIdOf?: ChatProgressDeps["taskIdOf"]; fails?: boolean } = {}) {
  const seen = { reads: 0, warned: 0 };
  const chatOf = (id: number) => chats.find((c) => c.id === id);
  const service = {
    steps: {
      countOf: () => {
        seen.reads++;
        if (fails) throw new Error("数を読めない");
        return { total: 9, checked: 6, list: { kind: "impl", number: 1 } };
      },
    },
  } as unknown as ChatProgressDeps["service"];
  const progress = createChatProgress({
    service,
    chatOf,
    *upward(chat) {
      for (let c: Chat | undefined = chat; c; c = c.parent_chat_id === null ? undefined : chatOf(c.parent_chat_id)) yield c;
    },
    taskIdOf,
    log: { warn: () => void seen.warned++ },
  });
  return { ...progress, seen };
}
const working = (patch: Parameters<typeof makeTaskRow>[1] = {}) => makeTaskRow(1, { state: "implementing", worker_chat_id: 7, ...patch });

test("チャットに添える進み: 頼まれた孫は深さ 0、親へさかのぼるほど深さが増え、同じタスクのほかのチャットには付けない", () => {
  const at = setup().attachOf(working());
  assert.deepEqual([7, 6, 5, 9].map((id) => at(id)?.depth ?? null), [0, 1, 2, null]);
  assert.deepEqual(at(5), { checked: 6, total: 9, name: "実装 1 のステップ", worker_chat_id: 7, depth: 2 });
});

test("チャットに添える進み: 頼まれたチャットがない・別のタスクにつながる・別のプロジェクトにあるなら付けない", () => {
  assert.equal(setup().progressOf(working({ worker_chat_id: 99 })), null);
  assert.equal(setup({ taskIdOf: () => 2 }).progressOf(working()), null);
  assert.equal(setup({ taskIdOf: () => null }).progressOf(working()), null);
  assert.equal(setup({ chats: [makeChat(7, { project_id: 2 })] }).progressOf(working()), null);
});

test("チャットに添える進み: 割合を出さない状態・頼まれたチャットの記録がないタスクでは、数を読まない", () => {
  const { progressOf, seen } = setup();
  for (const row of [working({ state: "impl_step_writing" }), working({ state: "impl_review_waiting" }), working({ state: "done" }), working({ worker_chat_id: null })]) assert.equal(progressOf(row), null);
  assert.equal(seen.reads, 0);
  progressOf(working());
  assert.equal(seen.reads, 1);
});

test("チャットに添える進み: 数を読めなければ進みだけを付けず、記録に残す（番号と状態は呼ぶ側がそのまま添える）", () => {
  const { attachOf, seen } = setup({ fails: true });
  assert.equal(attachOf(working())(7), null);
  assert.equal(seen.warned, 1);
});
