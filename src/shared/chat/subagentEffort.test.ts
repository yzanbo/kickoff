import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence } from "@shared/chat/testing";
import { collectSubagents } from "./subagents";

const pick = (events: Parameters<typeof collectSubagents>[0]) =>
  collectSubagents(events, {}, true).map((s) => ({ key: s.key, effort: s.effort, runEffort: s.runEffort, parentEffort: s.parentEffort }));

test("サブエージェントの深さ: 実際の値は agent_id = task_id のいちばん新しい値、起動したときのメインの深さ（実際の値、なければ予定）も足す", () => {
  const ev = eventSequence();
  const events = [
    ev("effort", { level: "high", planned: true }),
    ev("tool_use", { id: "u1", name: "Agent", input: { description: "調べる" } }),
    // 起動の呼び出しのフックで、メインの実際の値が呼び出しの直後に届く
    ev("effort", { level: "high" }),
    ev("subagent", { task_id: "t1", tool_use_id: "u1", description: "調べる", status: "running" }),
    ev("effort", { level: "medium", agent_id: "t1" }),
    ev("effort", { level: "low", agent_id: "t1" }),
    ev("effort", { level: "xhigh" }),
    ev("tool_use", { id: "u2", name: "Agent", input: { description: "書く", effort: "max" } }),
  ];
  assert.deepEqual(pick(events), [
    // 起動より後ろで変わったメインの値（xhigh）は、前に起動したものに写さない
    { key: "u1", effort: undefined, runEffort: "low", parentEffort: "high" },
    { key: "u2", effort: "max", runEffort: undefined, parentEffort: "xhigh" },
  ]);
});

test("サブエージェントの深さ: 入れ子は起動したサブエージェントの深さ（実際の値 → 指定 → その親）を受け継ぐ。記録 effort がなければ何も足さない", () => {
  const ev = eventSequence();
  const events = [
    ev("effort", { level: "high", planned: true }),
    ev("tool_use", { id: "outer", name: "Agent", input: { description: "外", effort: "low" } }),
    ev("tool_use", { id: "inner", name: "Agent", input: { description: "中" }, parent: "outer" }),
  ];
  assert.deepEqual(pick(events).find((s) => s.key === "inner"), { key: "inner", effort: undefined, runEffort: undefined, parentEffort: "low" });
  // 実際の値が届かなければ、その作業の予定
  assert.equal(pick(events).find((s) => s.key === "outer")?.parentEffort, "high");
  const plain = eventSequence();
  assert.deepEqual(pick([plain("tool_use", { id: "u1", name: "Agent", input: { description: "調べる" } })]), [{ key: "u1", effort: undefined, runEffort: undefined, parentEffort: undefined }]);
});
