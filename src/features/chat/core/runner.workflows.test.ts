// 実行のテスト: 作業の終わり方ごとの、動いていたワークフローの記録
import assert from "node:assert/strict";
import { test } from "vitest";
import { setupCore } from "@/app/core/testing/testCore";
import { until } from "@/foundation/core/testing/until";
import { ScriptedProvider, type Script } from "@/features/ai/core/testing";
import type { WorkflowRunData } from "@shared/ai/workflowRun";

const RUN: WorkflowRunData = { task_id: "w1", tool_use_id: "tu", name: "調査", run_id: "wf_a", script: null, session_id: "s1", status: "running", phase: null, agents: [], duration_ms: 0 };

/** 台本で 1 回動かし、終わったあとの記録を [種類, 終わり方] で返す */
async function endedWith(script: Script, act?: (h: ReturnType<typeof setupCore>, chatId: number) => unknown) {
  const core = setupCore(new ScriptedProvider(script));
  const { store, project, runner } = core;
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  await runner.message(chat.id, { text: "調べて" });
  await until(() => store.events.exists(chat.id, { type: "workflow" }));
  await act?.(core, chat.id);
  await until(() => !runner.isBusy(chat.id));
  return store.events.list(chat.id).flatMap((e): string[][] => (e.type === "workflow" || e.type === "result" ? [[e.type, e.data.status]] : e.type === "workflow_end" || e.type === "error" || e.type === "notice" ? [[e.type]] : []));
}

test("終わりまで届いたワークフローは終わりの印を足し、終わりの知らせのないまま作業が終わったら、途中で止まったにする", async () => {
  const done = await endedWith(async (_p, cb) => (cb.workflow?.(RUN), cb.workflow?.({ ...RUN, status: "completed" }), { status: "completed", sessionId: "s1" }));
  assert.deepEqual(done, [["workflow", "completed"], ["workflow_end"], ["result", "completed"]]);
  const network = await endedWith(async (_p, cb) => (cb.workflow?.(RUN), { status: "failed", sessionId: "s1", error: "Connection error.", network: true }));
  assert.deepEqual(network.slice(0, 3), [["workflow", "cut"], ["notice"], ["result", "failed"]], "お知らせは、止まった作業の中に出す（終わりの記録より前）");
});

test("例外で終わった作業（result を残さない）でも、途中で止まったにする", async () => {
  const thrown = await endedWith(async (_p, cb) => {
    cb.workflow?.(RUN);
    throw new Error("落ちた");
  });
  assert.deepEqual(thrown, [["workflow", "cut"], ["notice"], ["error"]]);
});

test("作業の中断で、AI がワークフローを「停止」で閉じても、途中で止まったにする", async () => {
  const cancelled = await endedWith(
    (_p, cb, signal) =>
      new Promise((resolve) => {
        cb.workflow?.(RUN);
        signal.addEventListener("abort", () => (cb.workflow?.({ ...RUN, status: "stopped" }), resolve({ status: "cancelled", sessionId: "s1" })), { once: true });
      }),
    ({ runner }, chatId) => runner.cancel(chatId),
  );
  assert.deepEqual(cancelled, [["workflow", "cut"], ["notice"], ["result", "cancelled"]]);
});

test("止めたワークフローの終わりがもう一度届いても（次に起きたとき）、サブエージェントの終わりとして残さない", async () => {
  const core = setupCore(new ScriptedProvider(async (_p, cb) => {
    for (const task_id of ["w1", "a1"]) cb.emit({ type: "subagent", task_id, tool_use_id: `tu-${task_id}`, description: "", status: "stopped" });
    return { status: "completed", sessionId: "s1" };
  }));
  const chat = core.store.chats.create({ project_id: core.project.id, provider: "claude", title: "c", status: "completed" });
  core.store.events.add(chat.id, { type: "workflow", ...RUN, status: "stopped" });
  await core.runner.message(chat.id, { text: "続けて" });
  await until(() => !core.runner.isBusy(chat.id));
  assert.deepEqual(core.store.events.list(chat.id, { types: ["subagent"] }).map((e) => e.type === "subagent" && e.data.task_id), ["a1"]);
});
