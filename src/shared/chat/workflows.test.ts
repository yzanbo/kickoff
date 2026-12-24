import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorkflowAgent, WorkflowRunData } from "@shared/ai/workflowRun";
import { eventSequence } from "./testing";
import { EMPTY_CHAT_LIVE, type ChatLive } from "./chatLive";
import { agentStateIn, countsOf, resumable, resumeAskedOf, resumedAlready, resumeStateOf, resumeStateOfAll, stoppedWorkflowsNotice, workflowProgressOf, workflowsToResume } from "./workflows";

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

test("［再開］の出し方: 自動で続ける間は隠し、人の答えや使用枠を待つ間は押せる。頼んだあとは「頼みました」", () => {
  const run = runOf("w1");
  const stateOf = (wait: ChatLive["resume_wait"], asked: string[] = []) => resumeStateOf(run, { runs: [run], chat: CHAT, asked: new Set(asked), wait });
  assert.deepEqual([stateOf(null), stateOf({ kind: "asking" }), stateOf({ kind: "usage_limit", resets_at: null })], ["ready", "ready", "ready"]);
  assert.deepEqual([stateOf({ kind: "reconnect" }), stateOf({ kind: "workplace" }), stateOf({ kind: "resuming" })], ["hidden", "hidden", "hidden"]);
  assert.equal(stateOf(null, ["w1"]), "asked");
  assert.equal(resumeStateOf(run, { runs: [run, runOf("w2", { run_id: "wf_w1" })], chat: CHAT, asked: new Set(["w1"]), wait: null }), "hidden", "もう再開した");
});

test("再開を頼んだもの: 頼んだ発言の作業が終わるまでと、これから送る指示の分。作業が終われば、また頼める", () => {
  const add = eventSequence();
  const events = [add("result", { status: "cancelled" }), add("user", { text: "再開", resume_workflows: ["w1"] })];
  assert.deepEqual([...resumeAskedOf(events, EMPTY_CHAT_LIVE)], ["w1"]);
  assert.deepEqual([...resumeAskedOf([...events, add("result", { status: "completed" })], EMPTY_CHAT_LIVE)], []);
  const message = { id: "q1", text: "再開", options: {}, attachments: [], created_at: "2026-11-17T00:00:00.000Z", resume_workflows: ["w2"] };
  assert.deepEqual([...resumeAskedOf([], { ...EMPTY_CHAT_LIVE, now: [message] })], ["w2"]);
  assert.deepEqual([...resumeAskedOf([], { ...EMPTY_CHAT_LIVE, queue: { ...EMPTY_CHAT_LIVE.queue, messages: [message] } })], ["w2"]);
});

test("サブエージェント 1 つの結果: 終わったワークフローで動いているまま残ったものだけを、停止と読む", () => {
  assert.deepEqual([agentStateIn({ status: "running" }, agent("running")), agentStateIn({ status: "cut" }, agent("running")), agentStateIn({ status: "cut" }, agent("done"))], ["running", "stopped", "done"]);
});

test("結果の残らない失敗（turn_end の付いた error）も作業の終わりと読む。途中で足された失敗の知らせは、終わりと数えない", () => {
  const add = eventSequence();
  const before = [add("workflow", runOf("古い")), add("result", { status: "cancelled" })];
  const failed = [add("workflow", runOf("w1")), add("error", { message: "伝えられませんでした" }), add("workflow", runOf("w2")), add("error", { message: "落ちた", turn_end: true })];
  assert.deepEqual(workflowsToResume([...before, ...failed], CHAT).map((r) => r.task_id), ["w1", "w2"]);

  const asked = [add("user", { text: "再開", resume_workflows: ["w1"] }), add("error", { message: "伝えられませんでした" })];
  assert.deepEqual([...resumeAskedOf(asked, EMPTY_CHAT_LIVE)], ["w1"], "まだ頼んだ作業の途中");
  assert.deepEqual([...resumeAskedOf([...asked, add("error", { message: "落ちた", turn_end: true })], EMPTY_CHAT_LIVE)], []);
});

test("まとめた［再開］の出し方: 1 件でも押せれば押せる。残りが頼んだものだけなら「頼みました」、どれも再開できなければ出さない", () => {
  const runs = [runOf("w1"), runOf("w2"), runOf("済み", { status: "completed", agents: [agent("done")] })];
  const stateOf = (taskIds: string[], asked: string[] = []) => resumeStateOfAll(taskIds, { runs, chat: CHAT, asked: new Set(asked), wait: null });
  assert.deepEqual([stateOf(["w1", "w2"], ["w1"]), stateOf(["w1", "済み"], ["w1"]), stateOf(["済み"]), stateOf(["ない"])], ["ready", "asked", "hidden", "hidden"]);
});

test("まとめて再開するもの: 終わりの記録が続いていれば 1 つの作業と数え、再開を頼んだまま失敗したものも含める", () => {
  const names = (events: Parameters<typeof workflowsToResume>[0]) => workflowsToResume(events, CHAT).map((r) => r.task_id);
  const add = eventSequence();
  const cut = [add("workflow", runOf("w1")), add("result", { status: "cancelled" })];
  assert.deepEqual(names([...cut, add("error", { message: "後始末の失敗", turn_end: true })]), ["w1"]);

  const failed = add("error", { message: "AI に届く前の失敗", turn_end: true });
  assert.deepEqual(names([...cut, add("user", { text: "再開", resume_workflows: ["w1"] }), { ...failed, id: failed.id + 10 }]), ["w1"]);
  assert.deepEqual(names([...cut, add("user", { text: "別の作業" }), { ...failed, id: failed.id + 10 }]), [], "頼んでいなければ、前の作業のものは選ばない");
});

test("まとめて再開するもの: 圧縮だけの実行の失敗は、前の作業の終わりとまとめない（圧縮は発言を残さないので、終わりの記録が続く）", () => {
  const names = (events: Parameters<typeof workflowsToResume>[0]) => workflowsToResume(events, CHAT).map((r) => r.task_id);
  const add = eventSequence();
  const partly = add("workflow", runOf("w1", { status: "completed", agents: [agent("done"), agent("failed")] }));
  const done = add("result", { status: "completed" });
  const compactFailed = [add("result", { status: "failed", network: true }), add("result", { status: "failed", usage_limit: { resets_at: null } }), add("result", { status: "failed" })];
  for (const failed of compactFailed) assert.deepEqual(names([partly, done, failed]), [], "最後まで終わった作業の、一部の失敗は勝手に再開しない");
  assert.deepEqual(names([partly, done, add("error", { message: "落ちた", turn_end: true })]), [], "結果の残らない失敗でも同じ");

  const [cut, cancelled, lost] = [add("workflow", runOf("w2")), add("result", { status: "cancelled" }), add("result", { status: "failed", network: true })];
  assert.deepEqual(names([cut, cancelled, lost]), [], "自分で止めた作業のものも、圧縮の失敗では再開しない");
  assert.deepEqual(names([cut, add("result", { status: "failed", network: true }), add("result", { status: "failed", network: true })]), ["w2"], "通信の切断で止まったままなら、続きから頼む");
});
