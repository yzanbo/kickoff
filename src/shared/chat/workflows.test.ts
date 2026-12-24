import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorkflowAgent, WorkflowRunData } from "@shared/ai/workflowRun";
import { eventSequence } from "./testing";
import { countsOf, resumable, resumedAlready, stoppedWorkflowsNotice, workflowProgressOf, workflowsToResume } from "./workflows";

const agent = (state: WorkflowAgent["state"]): WorkflowAgent => ({ agent_id: null, label: "a", model: null, phase: null, state });
const runOf = (taskId: string, patch: Partial<WorkflowRunData> = {}): WorkflowRunData => ({
  task_id: taskId,
  tool_use_id: null,
  name: taskId,
  run_id: `wf_${taskId}`,
  script: "workflows/scripts/a.js",
  session_id: "s1",
  status: "cut",
  phase: null,
  agents: [agent("done"), agent("running")],
  duration_ms: null,
  ...patch,
});
const CHAT = { provider: "claude", session_id: "s1" } as const;

test("数え方: 終わったワークフローで動いているまま残ったものは停止と数え、終わった数は成功と失敗の合計", () => {
  const agents = [agent("done"), agent("failed"), agent("running")];
  assert.deepEqual(countsOf({ status: "running", agents }), { total: 3, done: 1, failed: 1, stopped: 0, running: 1 });
  assert.deepEqual(countsOf({ status: "cut", agents }), { total: 3, done: 1, failed: 1, stopped: 1, running: 0 });
  assert.deepEqual(workflowProgressOf({ status: "cut", agents }), { done: 2, total: 3 });
});

test("続きから再開できるもの: 途中で止まった・失敗・これだけ止めたもの・一部が失敗したまま完了したもの", () => {
  const can = (patch: Partial<WorkflowRunData>, chat: Parameters<typeof resumable>[2] = CHAT) => resumable(runOf("w", patch), [runOf("w", patch)], chat);
  assert.deepEqual([can({}), can({ status: "failed" }), can({ status: "stopped" })], [true, true, true]);
  assert.equal(can({ status: "completed", agents: [agent("done"), agent("failed")] }), true);
  assert.equal(can({ status: "completed", agents: [agent("done")] }), false);
  assert.equal(can({ status: "running" }), false);
  assert.deepEqual([can({ run_id: null }), can({ script: null })], [false, false], "再開に要るものがない");
  assert.deepEqual([can({}, { ...CHAT, session_id: "s2" }), can({}, { ...CHAT, session_id: null }), can({}, { provider: "codex", session_id: "s1" })], [false, false, false], "会話が替わった・ほかの AI");
});

test("もう再開したもの（同じ Run ID の新しい行がある）は再開できない。再開した行も途中で止まれば、そちらだけを再開できる", () => {
  const [first, again] = [runOf("w1"), runOf("w2", { run_id: "wf_w1" })];
  assert.deepEqual([first, again].map((r) => resumedAlready(r, [first, again])), [true, false]);
  assert.deepEqual([first, again].map((r) => resumable(r, [first, again], CHAT)), [false, true]);
  const noId = [runOf("w1", { run_id: null }), runOf("w2", { run_id: null })];
  assert.equal(resumedAlready(noId[0], noId), false, "Run ID がないものどうしは、同じワークフローとみなさない");
});

test("まとめて再開するもの: 止まった作業で始まったものだけ。最後まで終わっていれば選ばず、これだけ止めたものは含めない", () => {
  const add = eventSequence();
  const names = (events: Parameters<typeof workflowsToResume>[0]) => workflowsToResume(events, CHAT).map((r) => r.task_id);
  const before = [add("workflow", runOf("古い")), add("result", { status: "cancelled" })];
  const now = [add("workflow", runOf("w1")), add("workflow", runOf("w2", { status: "stopped" })), add("workflow", runOf("w3", { status: "completed", agents: [agent("failed")] }))];
  assert.deepEqual(names([...before, ...now, add("result", { status: "failed" })]), ["w1", "w3"]);
  assert.deepEqual(names([...before, ...now, add("result", { status: "completed" })]), []);
  assert.deepEqual(names(now), [], "作業の終わりがなければ、どの作業が止まったか分からない");
});

test("まとめて再開するもの: 前の作業も通信の切断・使用枠の上限で終わっていれば、そこで止まったものも含める", () => {
  const add = eventSequence();
  const events = [
    add("workflow", runOf("w0")),
    add("result", { status: "failed" }),
    add("workflow", runOf("w1")),
    add("result", { status: "failed", usage_limit: { resets_at: null } }),
    add("workflow", runOf("w2")),
    add("result", { status: "failed", network: true }),
    add("workflow", runOf("w3", { run_id: "wf_w1" })),
    add("result", { status: "failed", network: true }),
  ];
  assert.deepEqual(workflowsToResume(events, CHAT).map((r) => r.task_id), ["w2", "w3"], "再開したあとにまた切れたら、新しいほうだけ");
});

test("お知らせ: 名前と進みを並べ、サブエージェントの数が分からなければ名前だけにする", () => {
  assert.equal(stoppedWorkflowsNotice([runOf("調査"), runOf("点検", { agents: [] })]), "ワークフロー 2 件（調査・1 / 2 終了、点検）は、作業の終わりとともに止まりました。");
});
