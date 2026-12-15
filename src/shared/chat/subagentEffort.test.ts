import assert from "node:assert/strict";
import { test } from "vitest";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { eventSequence, makeEvent } from "@shared/chat/testing";
import { indexOfEvents } from "./chatIndex";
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

test("サブエージェントの起動通知: 子の発言前からモデルと深さがカードに付き、並行起動や索引経由の再表示でも保たれる", () => {
  const events = [
    makeEvent(1, "tool_use", { id: "act-a", name: "Agent", input: { description: "alpha" } }),
    makeEvent(2, "subagent", { task_id: "th-a", tool_use_id: "act-a", description: "alpha", status: "running", model: "gpt-6.3-astra" }),
    makeEvent(3, "effort", { level: "high", agent_id: "th-a" }),
    makeEvent(4, "tool_use", { id: "act-b", name: "Agent", input: { description: "beta" } }),
    makeEvent(5, "subagent", { task_id: "th-b", tool_use_id: "act-b", description: "beta", status: "running", model: "gpt-6.3-mini" }),
    makeEvent(6, "effort", { level: "low", agent_id: "th-b" }),
    makeEvent(7, "tool_use", { id: "act-c", name: "Agent", input: { description: "gamma" } }),
    makeEvent(8, "subagent", { task_id: "th-c", tool_use_id: "act-c", description: "gamma", status: "running" }),
  ];
  const expected = [
    { key: "act-a", agentId: "th-a", runModel: "gpt-6.3-astra", runEffort: "high" },
    { key: "act-b", agentId: "th-b", runModel: "gpt-6.3-mini", runEffort: "low" },
    { key: "act-c", agentId: "th-c", runModel: undefined, runEffort: undefined },
  ];
  const pickRows = (list: ChatEvent[]) => collectSubagents(list, {}, true).map((s) => ({ key: s.key, agentId: s.agentId, runModel: s.runModel, runEffort: s.runEffort }));
  assert.deepEqual(pickRows(events), expected);
  const indexed = indexOfEvents(events, Number.MAX_SAFE_INTEGER, { approvalCallIds: [], backgroundCallIds: [] });
  assert.deepEqual(pickRows(indexed), expected);

  // 空白のみの深さは無視し、前後空白はトリムする
  const spaced = [
    makeEvent(1, "tool_use", { id: "a1", name: "Agent", input: { description: "x" } }),
    makeEvent(2, "subagent", { task_id: "t1", tool_use_id: "a1", description: "x", status: "running" }),
    makeEvent(3, "effort", { level: " high ", agent_id: "t1" }),
    makeEvent(4, "effort", { level: "   ", agent_id: "t1" }),
  ];
  assert.equal(collectSubagents(spaced, {}, true)[0].runEffort, "high");
});
