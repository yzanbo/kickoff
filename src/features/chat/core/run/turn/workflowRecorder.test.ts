import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { manualClock } from "@/foundation/core/testing/manualClock";
import type { ChatEventOf } from "@shared/chat/chatEvent";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import { createWorkflowRecorder, cutLeftWorkflows } from "./workflowRecorder";

const runOf = (patch: Partial<WorkflowRunData> = {}): WorkflowRunData => ({ task_id: "w1", tool_use_id: "tu", name: "調査", run_id: null, script: null, session_id: "s1", status: "running", phase: null, agents: [], duration_ms: 0, ...patch });

function setup() {
  const store = testStore();
  const project = store.projects.create({ name: "demo", repo_path: "/tmp/demo", provider: "claude" });
  const chatId = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "running", model: null }).id;
  const clock = manualClock();
  const abort = new AbortController();
  const recorder = createWorkflowRecorder({ chatId, store, clock, signal: abort.signal, add: (event) => store.events.add(chatId, event) });
  let writes = 0;
  store.logRevisions.subscribe(() => void writes++);
  const events = () => store.events.list(chatId);
  const row = (taskId = "w1") => events().find((e): e is ChatEventOf<"workflow"> => e.type === "workflow" && e.data.task_id === taskId)!.data;
  return { store, chatId, clock, abort, recorder, events, row, writes: () => writes };
}

test("途中の様子は 1 秒に 1 回まで書き、同じ中身なら書かない", async () => {
  const { clock, recorder, row, events, writes } = setup();
  recorder.note(runOf());
  for (const phase of ["a", "b", "c"]) recorder.note(runOf({ phase }));
  assert.deepEqual([row().phase, writes()], [null, 0]);
  await clock.advance(1000);
  assert.deepEqual([row().phase, writes()], ["c", 1]);
  await clock.advance(5000);
  recorder.note(runOf({ phase: "d" }));
  assert.deepEqual([row().phase, writes()], ["d", 2], "前に書いてから 1 秒たっていれば待たない");
  await clock.advance(5000);
  recorder.note(runOf({ phase: "d" }));
  assert.equal(writes(), 2);
  assert.equal(events().length, 1, "1 回のワークフローは 1 行");
});

test("動いている間は、かかった時間だけの変化では書かない。ほかの値と一緒に書き、途中で止まったときはいちばん新しい時間にする", async () => {
  const { clock, recorder, row, writes } = setup();
  recorder.note(runOf());
  for (const ms of [1000, 2000, 3000]) {
    recorder.note(runOf({ duration_ms: ms }));
    await clock.advance(1500);
  }
  assert.deepEqual([row().duration_ms, writes(), clock.pending], [0, 0, 0]);
  recorder.note(runOf({ duration_ms: 4000, phase: "確かめ" }));
  assert.deepEqual([row().duration_ms, writes()], [4000, 1]);
  await clock.advance(5000);
  recorder.note(runOf({ duration_ms: 9000, phase: "確かめ" }));
  recorder.close();
  assert.deepEqual([row().status, row().duration_ms, writes()], ["cut", 9000, 2]);
});

test("再開の ID と終わりは待たずに書き、終わりの印は 1 つだけ足す", async () => {
  const { clock, recorder, row, events } = setup();
  recorder.note(runOf());
  recorder.note(runOf({ run_id: "wf_a" }));
  assert.equal(row().run_id, "wf_a");
  recorder.note(runOf({ run_id: "wf_a", duration_ms: 10 }));
  recorder.note(runOf({ run_id: "wf_a", duration_ms: 20, status: "completed" }));
  assert.deepEqual([row().status, row().duration_ms], ["completed", 20]);
  await clock.advance(5000);
  assert.deepEqual([row().status, row().duration_ms], ["completed", 20], "待っていた途中の様子で上書きしない");
  recorder.note(runOf({ run_id: "wf_a", duration_ms: 20, status: "completed" }));
  recorder.close();
  assert.deepEqual(events().map((e) => e.type), ["workflow", "workflow_end"], "終わったものだけなら、お知らせは足さない");
});

test("作業が終わったら、動いているものだけを途中で止まったに書き換えてお知らせを足す。待っていた様子も入り、あとからは書かない", async () => {
  const { clock, recorder, row, events } = setup();
  recorder.note(runOf());
  const agent = { agent_id: null, model: null, phase: null };
  recorder.note(runOf({ duration_ms: 50, agents: [{ ...agent, label: "a", state: "done" }, { ...agent, label: "b", state: "failed" }, { ...agent, label: "c", state: "running" }] }));
  recorder.note(runOf({ task_id: "w2", status: "failed" }));
  recorder.close();
  assert.deepEqual([row().status, row().duration_ms], ["cut", 50]);
  assert.deepEqual(events().at(-1)!.data, { message: "ワークフロー 1 件（調査・2 / 3 終了）は、作業の終わりとともに止まりました。", stopped_workflows: ["w1"] });
  assert.deepEqual([row().status, row("w2").status], ["cut", "failed"]);
  assert.equal(clock.pending, 0);
  recorder.close();
  recorder.note(runOf({ status: "completed" }));
  recorder.note(runOf({ task_id: "w3" }));
  await clock.advance(5000);
  assert.equal(row().status, "cut");
  assert.deepEqual(events().map((e) => e.type), ["workflow", "workflow", "workflow_end", "notice"]);
});

test("これだけを止めたら停止、作業の中断で届いた停止は途中で止まったにする", () => {
  const one = setup();
  one.recorder.note(runOf());
  one.recorder.note(runOf({ status: "stopped" }));
  one.recorder.close();
  assert.equal(one.row().status, "stopped");

  const all = setup();
  all.recorder.note(runOf());
  all.abort.abort();
  all.recorder.note(runOf({ status: "stopped", duration_ms: 70 }));
  all.recorder.close();
  assert.deepEqual([all.row().status, all.row().duration_ms], ["cut", 70]);
  assert.deepEqual(all.events().map((e) => e.type), ["workflow", "notice"], "終わりの印は足さない");
});

test("起動のとき: 動いているまま残った行だけを、途中で止まったに書き換えてお知らせを足す。起動し直しても 2 回は足さない", () => {
  const { store, chatId, row, events } = setup();
  store.events.add(chatId, { type: "workflow", ...runOf() });
  store.events.add(chatId, { type: "workflow", ...runOf({ task_id: "w2", status: "completed" }) });
  cutLeftWorkflows(store, chatId);
  cutLeftWorkflows(store, chatId);
  assert.deepEqual([row().status, row("w2").status], ["cut", "completed"]);
  assert.deepEqual(events().flatMap((e) => (e.type === "notice" ? [e.data.stopped_workflows] : [])), [["w1"]]);
});

test("これだけを止めたあとに作業を中断し、同じ停止がもう一度届いても、停止のまま（まとめての再開に入れない）", () => {
  const { recorder, abort, row, events } = setup();
  recorder.note(runOf());
  recorder.note(runOf({ status: "stopped" }));
  abort.abort();
  recorder.note(runOf({ status: "stopped" }));
  recorder.close();
  assert.equal(row().status, "stopped");
  assert.deepEqual(events().map((e) => e.type), ["workflow", "workflow_end"]);
});

test("再開の ID が終わりの知らせより後に届いても、行に残す（すぐ終わるワークフロー）。終わりの印は増やさない", () => {
  const { recorder, row, events } = setup();
  recorder.note(runOf());
  recorder.note(runOf({ status: "failed" }));
  recorder.note(runOf({ status: "failed", run_id: "wf_a", script: "workflows/a.js" }));
  recorder.close();
  assert.deepEqual([row().status, row().run_id, row().script], ["failed", "wf_a", "workflows/a.js"]);
  assert.deepEqual(events().map((e) => e.type), ["workflow", "workflow_end"]);
});
