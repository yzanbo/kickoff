import assert from "node:assert/strict";
import { test } from "vitest";
import type { ResumeWait } from "@shared/chat/chatLive";
import { taskStallOf, type StallChatFacts } from "./stallModel";

const chat = (id: number, facts: Partial<StallChatFacts> = {}): StallChatFacts => ({ id, name: `c${id}`, resume: null, request: null, ...facts });
const ASKING: ResumeWait = { kind: "asking" };
const RECONNECT: ResumeWait = { kind: "reconnect" };
const LIMIT: ResumeWait = { kind: "usage_limit", resets_at: "2026-12-01T00:00:00.000Z" };

test("止まり方: 待ちがなければ null。いまの依頼が送信待ちに残っていれば、理由を添えて先に出す（送る準備の間に止めて残ったものは、理由が null）", () => {
  assert.equal(taskStallOf(chat(1), [chat(2)]), null);
  for (const reason of ["paused", "trust", "workplace", "note", "handoff", "editing", null] as const)
    assert.deepEqual(taskStallOf(chat(1, { request: { reason } }), [chat(2, { resume: ASKING })]), { kind: "queue", chat: { id: 1, name: "c1" }, reason }, String(reason));
});

test("止まり方: 送信待ちが再開の待ちのために止まっていれば、再開の待ちで答えて依頼が残っていることを添える。再開の待ちがなければ送信待ちのまま", () => {
  const chatRef = { id: 1, name: "c1" };
  assert.deepEqual(taskStallOf(chat(1, { request: { reason: "recovery" }, resume: LIMIT }), []), { kind: "resume", chat: chatRef, wait: LIMIT, request_queued: true });
  assert.deepEqual(taskStallOf(chat(1, { request: { reason: "hold" }, resume: ASKING }), []), { kind: "resume", chat: chatRef, wait: ASKING, request_queued: true });
  // 枠の戻る時刻が分からない・自動の再開を切っているときは、送信待ちを止めたまま何も待っていない（null にすると、残っている依頼に気づかず頼み直してしまう）
  assert.deepEqual(taskStallOf(chat(1, { request: { reason: "recovery" } }), []), { kind: "queue", chat: chatRef, reason: "recovery" });
  // 利用者が止めた送信待ちは、再開の待ちがあっても送信待ちで答える
  assert.deepEqual(taskStallOf(chat(1, { request: { reason: "paused" }, resume: LIMIT }), []), { kind: "queue", chat: chatRef, reason: "paused" });
});

test("止まり方: 再開の待ちは作業を頼んだチャットと子孫から、答えが要る → 動き出す → 長く待つ の順に選ぶ。同じ種類なら作業を頼んだチャットが先", () => {
  const pick = (worker: ResumeWait | null, ...rest: (ResumeWait | null)[]) => {
    const stall = taskStallOf(
      chat(1, { resume: worker }),
      rest.map((resume, i) => chat(i + 2, { resume })),
    );
    return stall?.kind === "resume" ? [stall.chat.id, stall.wait.kind, stall.request_queued] : stall;
  };
  assert.deepEqual(pick(null, null, RECONNECT), [3, "reconnect", false]);
  assert.deepEqual(pick(LIMIT, RECONNECT, ASKING), [3, "asking", false]);
  assert.deepEqual(pick(LIMIT, { kind: "workplace" }, { kind: "resuming" }), [3, "resuming", false]);
  assert.deepEqual(pick(LIMIT, RECONNECT), [2, "reconnect", false]);
  assert.deepEqual(pick(RECONNECT, RECONNECT), [1, "reconnect", false]);
});
