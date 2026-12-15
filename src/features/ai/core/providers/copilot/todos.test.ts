// Copilot の ToDo 非同期読み出しの競合対策（終了後遮断・世代管理・連続発火畳み込み・待機上限）と agentId サブエージェント除外を確かめる
import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred, settle } from "@shared/foundation/testing/async";
import { until } from "@/app/core/testing/testCore";
import { fakeCopilotClient } from "@/features/ai/core/testing/fakeCopilotClient";
import { recorder, turnParams } from "@/features/ai/core/providers/testing/contract";
import { CopilotProvider } from "./provider";
import { runCopilotTurn } from "./turn";
import type { CopilotSqlTodoRow } from "./sdk";

test("idle(true) や send 例外で終わったあとに遅延 readSqlTodos が解決しても cb.todos を呼ばない", async () => {
  // 1) session.idle({ aborted: true }) で終わったあと
  const fakeAbort = fakeCopilotClient();
  const gateAbort = deferred<CopilotSqlTodoRow[]>();
  fakeAbort.sqlTodos = () => gateAbort.promise;
  fakeAbort.onSend = (s) => {
    s.emit("user.message", { content: "x" });
    s.emit("session.todos_changed", {});
    s.idle(true);
  };
  const recAbort = recorder();
  const resAbort = await runCopilotTurn({ clientFactory: fakeAbort.factory, baseEnv: {} }, turnParams(), recAbort.cb, new AbortController().signal);
  assert.equal(resAbort.status, "cancelled");
  gateAbort.resolve([{ id: "1", title: "遅延", status: "done" }]);
  await settle();
  assert.deepEqual(recAbort.todos, []);

  // 2) send() が例外を投げたあと（購読解除され遅延結果も捨てられる）
  const fakeErr = fakeCopilotClient();
  const gateErr = deferred<CopilotSqlTodoRow[]>();
  fakeErr.sqlTodos = () => gateErr.promise;
  const factory: typeof fakeErr.factory = (opts) => {
    const client = fakeErr.factory(opts);
    return {
      ...client,
      createSession: async (config) => {
        const s = await client.createSession(config);
        return {
          ...s,
          send: async () => {
            fakeErr.sessions.at(-1)!.emit("session.todos_changed", {});
            throw new Error("send failed");
          },
        };
      },
    };
  };
  const recErr = recorder();
  const resErr = await runCopilotTurn({ clientFactory: factory, baseEnv: {} }, turnParams(), recErr.cb, new AbortController().signal);
  assert.equal(resErr.status, "failed");
  gateErr.resolve([{ id: "2", title: "例外後の遅延", status: "pending" }]);
  await settle();
  assert.deepEqual(recErr.todos, []);
});

test("readSqlTodos 待機中に update_todo が届いたら古い SQL 結果で上書きせず、次の変更は反映する", async () => {
  const fake = fakeCopilotClient();
  const gate1 = deferred<CopilotSqlTodoRow[]>();
  let calls = 0;
  fake.sqlTodos = () => {
    calls++;
    if (calls === 1) return gate1.promise;
    return [{ id: "sql-2", title: "最新 SQL", status: "done" }];
  };
  fake.onSend = async (s) => {
    s.emit("user.message", { content: "x" });
    s.emit("session.todos_changed", {});
    await until(() => calls === 1);
    // 非同期読み出しの途中で update_todo が同期到着して世代を進める
    s.emit("tool.execution_start", { toolCallId: "u1", toolName: "update_todo", arguments: { todos: "- [x] 同期" } });
    gate1.resolve([{ id: "sql-1", title: "古い SQL", status: "pending" }]);
    await settle();
    s.emit("session.todos_changed", {});
    await until(() => calls === 2);
    await settle();
    s.idle();
  };
  const rec = recorder();
  const res = await new CopilotProvider({ clientFactory: fake.factory }).run(turnParams(), rec.cb, new AbortController().signal);
  assert.equal(res.status, "completed");
  assert.deepEqual(
    rec.todos.map((t) => t.items.map((i) => i.content)),
    [["同期"], ["最新 SQL"]],
  );
});

test("読み出し中の連続 session.todos_changed は 1 回の再読み出しへ畳み込む", async () => {
  const fake = fakeCopilotClient();
  const gate1 = deferred<CopilotSqlTodoRow[]>();
  let calls = 0;
  fake.sqlTodos = () => {
    calls++;
    if (calls === 1) return gate1.promise;
    return [{ id: "2", title: "最終", status: "done" }];
  };
  fake.onSend = async (s) => {
    s.emit("user.message", { content: "x" });
    s.emit("session.todos_changed", {});
    await until(() => calls === 1);
    for (let i = 0; i < 4; i++) s.emit("session.todos_changed", {});
    gate1.resolve([{ id: "1", title: "最初", status: "pending" }]);
    s.idle();
  };
  const rec = recorder();
  const res = await runCopilotTurn({ clientFactory: fake.factory, baseEnv: {} }, turnParams(), rec.cb, new AbortController().signal);
  assert.equal(res.status, "completed");
  assert.equal(calls, 2);
  assert.deepEqual(
    rec.todos.map((t) => t.items.map((i) => i.content)),
    [["最初"], ["最終"]],
  );
});

test("終了前の readSqlTodos 待機がタイムアウトしたらターンを終え、あとから解決しても無視する", async () => {
  const fake = fakeCopilotClient();
  const gate = deferred<CopilotSqlTodoRow[]>();
  fake.sqlTodos = () => gate.promise;
  fake.onSend = (s) => {
    s.emit("user.message", { content: "x" });
    s.emit("session.todos_changed", {});
    s.idle();
  };
  const rec = recorder();
  const res = await runCopilotTurn({ clientFactory: fake.factory, baseEnv: {}, todoDrainTimeoutMs: 20 }, turnParams(), rec.cb, new AbortController().signal);
  assert.equal(res.status, "completed");
  gate.resolve([{ id: "late", title: "期限切れ", status: "pending" }]);
  await settle();
  assert.deepEqual(rec.todos, []);
});

test("update_todo は parentToolCallId なしでもトップレベル agentId があればサブエージェント分として除外する", async () => {
  const fake = fakeCopilotClient();
  fake.onSend = (s) => {
    s.emit("user.message", { content: "x" });
    s.emit("tool.execution_start", { toolCallId: "t-sub", toolName: "update_todo", arguments: { todos: "- [ ] 子の手順" } }, { agentId: "sub-1" });
    s.emit("tool.execution_complete", { toolCallId: "t-sub", success: true, result: { content: "ok" } }, { agentId: "sub-1" });
    s.emit("tool.execution_start", { toolCallId: "t-main", toolName: "update_todo", arguments: { todos: "- [x] 親の手順" } });
    s.idle();
  };
  const rec = recorder();
  const res = await runCopilotTurn({ clientFactory: fake.factory, baseEnv: {} }, turnParams(), rec.cb, new AbortController().signal);
  assert.equal(res.status, "completed");
  assert.deepEqual(
    rec.todos.map((t) => t.items.map((i) => i.content)),
    [["親の手順"]],
  );
  assert.equal(rec.events.some((e) => (e.type === "tool_use" && e.id === "t-sub") || (e.type === "tool_result" && e.tool_use_id === "t-sub")), false);
});
