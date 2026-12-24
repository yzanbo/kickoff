import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import type { WorkflowAgent, WorkflowRunData } from "@shared/ai/workflowRun";
import { WorkflowTaskRow } from "./WorkflowTaskRow";
import { phaseGroupsOf, workflowEndText } from "./workflowTexts";

const agent = (label: string, state: WorkflowAgent["state"], phase: string | null = null): WorkflowAgent => ({ agent_id: null, label, model: null, phase, state });
const runOf = (patch: Partial<WorkflowRunData> = {}): WorkflowRunData => ({
  task_id: "w1",
  tool_use_id: null,
  name: "点検",
  run_id: "wf_1",
  script: null,
  session_id: "s1",
  status: "completed",
  phase: null,
  agents: [],
  duration_ms: null,
  ...patch,
});

test("終わりの 1 行: 全体の数・成功と失敗と停止・かかった時間。0 件の失敗と停止、分からない数と時間は省く", () => {
  const agents = [agent("a", "done"), agent("b", "failed"), agent("c", "running")];
  assert.equal(workflowEndText(runOf({ agents, duration_ms: 200_000 })), "ワークフロー「点検」が終わりました（3 件: 成功 1・失敗 1・停止 1・3分20秒）");
  assert.equal(workflowEndText(runOf({ status: "failed", agents: [agent("a", "failed")] })), "ワークフロー「点検」が失敗しました（1 件: 成功 0・失敗 1）");
  assert.equal(workflowEndText(runOf({ status: "stopped" })), "ワークフロー「点検」が止まりました");
});

test("段階ごとの組: 段階は初めに出てきた順、中は始まった順。終わったワークフローで動いているままのものは停止", () => {
  const agents = [agent("a", "done", "調べる"), agent("b", "running", "確かめる"), agent("c", "failed", "調べる")];
  const shape = (status: WorkflowRunData["status"]) => phaseGroupsOf({ status, agents }).map((g) => [g.phase, g.agents.map((a) => `${a.agent.label}:${a.state}`)]);
  assert.deepEqual(shape("running"), [["調べる", ["a:done", "c:failed"]], ["確かめる", ["b:running"]]]);
  assert.deepEqual(shape("stopped")[1], ["確かめる", ["b:stopped"]]);
});

test("動いている間の行: 終わった数 / 全体の数といまの段階を出し、数が分からなければ名前だけにする", () => {
  const row = (run: WorkflowRunData) => renderToStaticMarkup(createElement(WorkflowTaskRow, { run, stopButton: null }));
  const running = runOf({ status: "running", phase: "確かめる", agents: [agent("a", "done", "調べる"), agent("b", "failed", "調べる"), agent("c", "running", "確かめる")] });
  assert.match(row(running), /2 \/ 3 終了・確かめる/);
  assert.doesNotMatch(row(runOf({ status: "running" })), /workflow-progress/);
});
