import assert from "node:assert/strict";
import { test } from "vitest";
import { makeEvent } from "@shared/chat/testing";
import { BASE_CHAT_OPTIONS } from "@shared/settings/testing";
import { failedTurnOf, lowerEffort, workflowResumeBody } from "./retryActions";

test("失敗の直す操作: いちばん新しい作業が失敗で終わったときだけ（通信の切断・使用枠の上限・そのあと発言したものは除く）", () => {
  const base = [makeEvent(1, "user", { text: "直して" }), makeEvent(2, "text", { text: "…" })];
  assert.deepEqual(failedTurnOf([...base, makeEvent(3, "result", { status: "failed", text: "API Error: 500" })]), { resultId: 3, prompt: { eventId: 1, text: "直して" } });
  assert.equal(failedTurnOf([...base, makeEvent(3, "result", { status: "completed" })]), undefined);
  assert.equal(failedTurnOf([...base, makeEvent(3, "result", { status: "cancelled" })]), undefined);
  assert.equal(failedTurnOf([...base, makeEvent(3, "result", { status: "failed", network: true })]), undefined);
  assert.equal(failedTurnOf([...base, makeEvent(3, "result", { status: "failed", text: "Claude AI usage limit reached", usage_limit: { resets_at: null } })]), undefined);
  assert.equal(failedTurnOf([...base, makeEvent(3, "result", { status: "failed" }), makeEvent(4, "user", { text: "次" })]), undefined);
  // 終わりのあとのお知らせは見ない
  assert.equal(failedTurnOf([...base, makeEvent(3, "result", { status: "failed" }), makeEvent(4, "notice", { message: "…" })])?.resultId, 3);
});

test("失敗の直す操作: 推論の深さを 1 段階下げる（選べるものの中で。決まっていなければ既定から、既定も分からなければ中）", () => {
  const all = ["low", "medium", "high", "xhigh", "max"] as const;
  assert.equal(lowerEffort("high", null, all), "medium");
  assert.equal(lowerEffort("low", null, all), undefined);
  assert.equal(lowerEffort(null, "xhigh", all), "high");
  assert.equal(lowerEffort(null, null, all), "medium");
  assert.equal(lowerEffort("max", null, ["low", "high", "max"]), "high");
});

test("ワークフローの再開を頼む本文: 名前を並べた文と、頼むものの ID を付け、作業中でも待たせずに伝える", () => {
  const body = workflowResumeBody([{ task_id: "w1", name: "調査" }, { task_id: "w2", name: "点検" }], BASE_CHAT_OPTIONS);
  assert.match(body.text, /^【ワークフローの再開】「調査」・「点検」\n/);
  assert.deepEqual([body.when, body.resume_workflows, body.options], ["now", ["w1", "w2"], BASE_CHAT_OPTIONS]);
});
