import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence, makeEvent } from "@shared/chat/testing";
import { mainTurnEffort } from "./turnEffort";

test("作業の深さ: いちばん新しい予定より後ろの、メインのいちばん新しい実際の値を読む（サブエージェントの値は数えない）", () => {
  const ev = eventSequence();
  const events = [
    ev("effort", { level: "low", planned: true }),
    ev("effort", { level: "low" }),
    ev("user", { text: "次" }),
    ev("effort", { level: "high", planned: true }),
    ev("effort", { level: "medium", agent_id: "a1" }),
  ];
  // 新しい作業の実際の値はまだ届いていない（前の作業の low は数えない）
  assert.deepEqual(mainTurnEffort(events), { actual: null, planned: "high" });
  assert.deepEqual(mainTurnEffort([...events, ev("effort", { level: "high" }), ev("effort", { level: "medium" })]), { actual: "medium", planned: "high" });
});

test("作業の深さ: 記録 effort がなければ null、予定の記録がなく実際の値だけなら予定は null", () => {
  assert.equal(mainTurnEffort([makeEvent(1, "user", { text: "こんにちは" })]), null);
  assert.equal(mainTurnEffort([makeEvent(1, "effort", { level: "low", agent_id: "a1" })]), null);
  assert.deepEqual(mainTurnEffort([makeEvent(1, "effort", { level: "low" })]), { actual: "low", planned: null });
  // 「指定しない」で既定も分からなかった作業
  assert.deepEqual(mainTurnEffort([makeEvent(1, "effort", { level: null, planned: true })]), { actual: null, planned: null });
});
