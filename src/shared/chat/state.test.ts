import assert from "node:assert/strict";
import { test } from "vitest";
import { agentStateOf, boardColumnOf, failureRemains, needsAttention, showsBold } from "./state";
import { makeChat } from "@shared/chat/testing";
import type { Chat } from "./types";

/** 作業中・既読のチャットと、項目を変えたチャットを作る補助 */
function mk() {
  const chat = makeChat(1, { status: "running", unread: false });
  return { chat, with: (patch: Partial<Chat>) => ({ ...chat, ...patch }) };
}

test("エージェントの状態は 回答待ち → 失敗 → 作業中 → 未読 → 既読 の優先順で決まる", () => {
  const { chat, with: w } = mk();
  assert.equal(agentStateOf(chat, true), "needs_input");
  assert.equal(agentStateOf(chat, false), "running");
  assert.equal(agentStateOf(w({ status: "failed", unread: true }), false), "failed");
  assert.equal(agentStateOf(w({ status: "completed", unread: true }), false), "unread");
  assert.equal(agentStateOf(w({ status: "completed", unread: false }), false), "read");
  // 失敗していても、回答待ちの依頼があれば回答待ち
  assert.equal(agentStateOf(w({ status: "failed", unread: true }), true), "needs_input");
});

test("失敗は読んだあとも手当てするまで残り、確認した・自動の再開を待つ失敗はふつうの未読 → 既読", () => {
  const { with: w } = mk();
  // 失敗の扱いがない（本当の失敗）: 読んでも失敗のまま
  assert.equal(agentStateOf(w({ status: "failed", unread: false }), false), "failed");
  assert.equal(failureRemains(w({ status: "failed" })), true);
  // 確認した: 未読の印に従う（未読にすれば未読、既読なら既読）
  for (const failure_handling of ["acknowledged", "awaiting_resume"] as const) {
    assert.equal(agentStateOf(w({ status: "failed", unread: true, failure_handling }), false), "unread");
    assert.equal(agentStateOf(w({ status: "failed", unread: false, failure_handling }), false), "read");
    assert.equal(failureRemains(w({ status: "failed", failure_handling })), false);
  }
  // 失敗でなければ、失敗の扱いは見ない
  assert.equal(failureRemains(w({ status: "completed" })), false);
  assert.equal(failureRemains(w({ status: "cancelled" })), false);
});

test("カンバンの列は AI の状態だけで決まる（作業中 → 回答待ち → 未読 → 既読 → 失敗。失敗は未読の列に入れない）", () => {
  const { chat, with: w } = mk();
  assert.equal(boardColumnOf(agentStateOf(chat, false)), "running");
  assert.equal(boardColumnOf(agentStateOf(chat, true)), "needs_input");
  assert.equal(boardColumnOf(agentStateOf(w({ status: "completed", unread: true }), false)), "unread");
  assert.equal(boardColumnOf(agentStateOf(w({ status: "failed", unread: true }), false)), "failed");
  // 読んだあとも手当てするまで失敗の列
  assert.equal(boardColumnOf(agentStateOf(w({ status: "failed", unread: false }), false)), "failed");
  assert.equal(boardColumnOf(agentStateOf(w({ status: "completed", unread: false }), false)), "read");
  assert.equal(boardColumnOf(agentStateOf(w({ status: "failed", unread: false, failure_handling: "acknowledged" }), false)), "read");
});

test("needsAttention: 回答待ち・未読・失敗（読んだあとに残った失敗も）が要対応。作業中・既読は入らない", () => {
  const { with: w } = mk();
  assert.equal(needsAttention("needs_input"), true);
  assert.equal(needsAttention("unread"), true);
  assert.equal(needsAttention(agentStateOf(w({ status: "failed", unread: false }), false)), true);
  assert.equal(needsAttention("running"), false);
  assert.equal(needsAttention("read"), false);
});

test("showsBold: 失敗した行は、まだ読んでいない間だけ太字。読んだあとは失敗の印だけ残す", () => {
  const { with: w } = mk();
  const bold = (patch: Partial<Chat>, approval = false) => {
    const chat = w(patch);
    return showsBold(agentStateOf(chat, approval), chat.unread);
  };
  assert.equal(bold({ status: "failed", unread: true }), true);
  assert.equal(bold({ status: "failed", unread: false }), false);
  assert.equal(bold({ status: "completed", unread: true }), true);
  assert.equal(bold({ status: "completed", unread: false }), false);
  // 作業中のまま読んでいない返答がある・回答待ち
  assert.equal(bold({ status: "running", unread: true }), true);
  assert.equal(bold({ status: "running", unread: false }), false);
  assert.equal(bold({ status: "running", unread: false }, true), true);
});
