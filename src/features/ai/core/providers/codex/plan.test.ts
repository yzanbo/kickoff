// Codex の turn/plan/updated に外部から不正な型の値が混ざっても落ちずに安全に処理できることを確かめる
import assert from "node:assert/strict";
import { test } from "vitest";
import { withGate } from "@/app/core/testing/testGate";
import { fakeCodexServer, type FakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import { recorder, turnParams } from "@/features/ai/core/providers/testing/contract";
import { CodexProvider } from "./provider";

function onTurn(server: FakeCodexServer, script: (s: FakeCodexServer) => Promise<void> | void) {
  server.handle("turn/start", (_p, s) => {
    setImmediate(() => void Promise.resolve(script(s)));
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
}

test("turn/plan/updated: 数値の explanation や null・不正要素を含む plan でも例外にならず有効項目だけ cb.todos に渡す", async () => {
  const server = fakeCodexServer();
  onTurn(server, (s) => {
    s.notify("turn/plan/updated", {
      threadId: "thr-1",
      turnId: "turn-1",
      explanation: 123,
      plan: [null, "文字列要素", { step: 999, status: "inProgress" }, { step: "正しい項目", status: "completed" }],
    });
    s.notify("turn/completed", { threadId: "thr-1", turn: { id: "turn-1", status: "completed", error: null } });
  });
  const rec = recorder();
  const ac = new AbortController();
  const p = withGate(turnParams(), rec.cb.requestApproval, ac.signal, {});
  const res = await new CodexProvider({ spawn: server.spawn }).run(p, rec.cb, ac.signal);
  assert.equal(res.status, "completed");
  assert.deepEqual(rec.todos, [
    {
      session_id: "thr-1",
      merge: false,
      items: [
        { id: null, content: "", status: "in_progress" },
        { id: null, content: "正しい項目", status: "completed" },
      ],
    },
  ]);
});
