import assert from "node:assert/strict";
import { test } from "vitest";
import type { SDKMessage } from "./wire";
import { createWorkflowTracker } from "./workflows";

// 同梱の Claude Code で実際に届いた形（run_id の 0my… は作業の回の ID で、再開に使う wf_… とは別）
const DIR = "/Users/me/.claude/projects/-tmp-demo/s1";
const base = { task_id: "w5irgzuuw", run_id: "0my0d6oi7-c5445f6f", tool_use_id: "toolu_1", session_id: "s1" };
const msg = (m: object) => m as unknown as SDKMessage;
const started = msg({ type: "system", subtype: "task_started", ...base, description: "2 つの計算", task_type: "local_workflow", workflow_name: "compute", prompt: "長い依頼" });
const launched = (scriptPath = `${DIR}/workflows/scripts/compute-wf_a1.js`) =>
  msg({ type: "user", session_id: "s1", message: { role: "user", content: [] }, tool_use_result: { status: "async_launched", taskId: base.task_id, taskType: "local_workflow", workflowName: "compute", runId: "wf_a1", scriptPath } });
const phase = (index: number, title: string) => ({ type: "workflow_phase", index, title });
const agent = (index: number, state: string, phaseIndex = 1, more: object = {}) => ({ type: "workflow_agent", index, label: `計算 ${index}`, phaseIndex, phaseTitle: `段階 ${phaseIndex}`, agentId: `a${index}`, model: "claude-haiku-5-5", state, promptPreview: "依頼", ...more });
const progress = (items?: object[], ms = 100) => msg({ type: "system", subtype: "task_progress", ...base, description: "", usage: { total_tokens: 0, tool_uses: 0, duration_ms: ms }, ...(items ? { workflow_progress: items } : {}) });
const ended = (status: string, items?: object[], more: object = {}) => msg({ type: "system", subtype: "task_notification", ...base, status, summary: "", usage: { total_tokens: 0, tool_uses: 0, duration_ms: 900 }, ...(items ? { workflow_progress: items } : {}), ...more });

test("始まりから終わりまで: 再開の ID とスクリプトはツールの結果から、段階と一覧は途中経過から読む。一覧のない途中経過では前の一覧を残す", () => {
  const track = createWorkflowTracker();
  assert.deepEqual(track(started), { task_id: base.task_id, tool_use_id: "toolu_1", name: "compute", run_id: null, script: null, session_id: "s1", status: "running", phase: null, agents: [], duration_ms: null });
  const withId = track(launched());
  assert.deepEqual([withId?.run_id, withId?.script], ["wf_a1", "workflows/scripts/compute-wf_a1.js"]);
  assert.equal(track(progress([phase(1, "段階 1"), phase(2, "段階 2")]))?.phase, "段階 1");
  track(progress([phase(1, "段階 1"), agent(1, "done"), agent(2, "start", 2)]));
  const mid = track(progress(undefined, 500));
  assert.deepEqual([mid?.phase, mid?.duration_ms, mid?.agents.map((a) => a.state)], ["段階 2", 500, ["done", "running"]]);
  const end = track(ended("completed", [agent(1, "done"), agent(2, "error", 2, { error: "落ちた" })]));
  assert.deepEqual([end?.status, end?.duration_ms, end?.run_id], ["completed", 900, "wf_a1"]);
  assert.deepEqual(end?.agents[1], { agent_id: "a2", label: "計算 2", model: "claude-haiku-5-5", phase: "段階 2", state: "failed" });
});

test("ツールの結果が始まりより先に届いても合わせる。会話のフォルダの外のスクリプトは覚えない", () => {
  const track = createWorkflowTracker();
  assert.equal(track(launched()), undefined);
  assert.equal(track(started)?.run_id, "wf_a1");
  for (const path of ["/tmp/other.js", `${DIR}/../s2/x.js`, `${DIR}/`]) {
    const other = createWorkflowTracker();
    other(started);
    assert.deepEqual([other(launched(path))?.run_id, other(progress())?.script], ["wf_a1", null], path);
  }
});

test("知らない形でも落ちない: 知らない状態は動いているとみなし、読めない一覧は空のまま", () => {
  const track = createWorkflowTracker();
  track(started);
  for (const items of ["x", [null, 1, { type: "workflow_agent" }, { type: "ほか", index: 1 }]]) assert.deepEqual(track(progress(items as object[]))?.agents, []);
  assert.deepEqual(track(progress([{ type: "workflow_agent", index: 1, state: "paused" }]))?.agents, [{ agent_id: null, label: "", model: null, phase: null, state: "running" }]);
  assert.equal(track(msg({ type: "user", message: { role: "user", content: [] }, tool_use_result: "文" })), undefined);
  assert.equal(track(msg({ type: "user", message: { role: "user", content: [] }, tool_use_result: { taskId: "a", taskType: "local_agent" } })), undefined);
});

test("ワークフローでない作業と、再開したプロセスが前の回を閉じた知らせは受けない", () => {
  const track = createWorkflowTracker();
  assert.equal(track(msg({ type: "system", subtype: "task_started", ...base, description: "", task_type: "local_bash" })), undefined);
  assert.equal(track(ended("completed")), undefined);
  track(started);
  assert.equal(track(ended("stopped", undefined, { reason: "unfinished_at_resume" })), undefined);
  assert.equal(track(progress())?.status, "running");
});

test("ワークフローと一緒に止まったサブエージェント（endedWithRun）は、失敗と読まない", () => {
  const track = createWorkflowTracker();
  track(started);
  const items = [agent(1, "error", 1, { error: "落ちた" }), agent(2, "error", 1, { error: "Stopped because the workflow was stopped", endedWithRun: "stopped" })];
  track(progress(items));
  assert.deepEqual(track(ended("stopped", items))?.agents.map((a) => a.state), ["failed", "running"]);
});
