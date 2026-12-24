import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatTask } from "@shared/chat/chatTask";
import { withWaitsHint } from "./waitsHint";

const task = (patch: Partial<ChatTask>): ChatTask => ({ number: 145, name: "t", state: "design_checking", state_changed_at: "2026-12-01T00:00:00Z", link: "direct", ...patch });
const waits = [
  { number: 143, name: "b", state: "done" as const, reason: null },
  { number: 126, name: "a", state: "implementing" as const, reason: "重なる" },
];

test("タブの説明: 済んでいない相手がいるときだけ、完了待ちを 1 行足す", () => {
  assert.equal(withWaitsHint("0145 t", { task: task({ waits }) }), "0145 t\n0126 の完了待ち");
  assert.equal(withWaitsHint("0145 t", { task: task({ waits, state: "done" }) }), "0145 t");
  assert.equal(withWaitsHint("0145 t", { task: task({}) }), "0145 t");
  assert.equal(withWaitsHint("名前", { task: null }), "名前");
  assert.equal(withWaitsHint("名前", undefined), "名前");
});
