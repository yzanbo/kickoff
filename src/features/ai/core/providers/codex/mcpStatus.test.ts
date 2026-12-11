import { test } from "vitest";
import assert from "node:assert/strict";
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import { createCodexMcpStatus } from "./mcpStatus";
import type { McpServerStatusUpdatedNotification } from "./protocol";

const note = (threadId: string | null, name: string, patch: Partial<McpServerStatusUpdatedNotification> = {}): McpServerStatusUpdatedNotification => ({ threadId, name, status: "starting", error: null, failureReason: null, ...patch });

test("このチャットのスレッドの分だけ、ID が分かる前に届いたものも貯めて出す（フックの信頼を聞く一時のスレッドと Kickoff の道具は出さない）", () => {
  const told: McpServerStatus[][] = [];
  const status = createCodexMcpStatus((servers) => told.push(servers), new Set(["kickoff_chat"]));
  status.note(note("probe", "db"));
  status.note(note("real", "db"));
  status.note(note("real", "kickoff_chat", { status: "ready" }));
  assert.equal(told.length, 0);
  status.opened("real");
  assert.deepEqual(told, [[{ name: "db", scope: null, state: "pending", error: null }]]);
  status.note(note("probe", "db", { status: "ready" }));
  assert.equal(told.length, 1);
  status.note(note("real", "db", { status: "ready" }));
  assert.deepEqual(told.at(-1), [{ name: "db", scope: null, state: "connected", error: null }]);
});

test("失敗・ログインが要る・取りやめ（理由がなければ Kickoff の文）", () => {
  const told: McpServerStatus[][] = [];
  const status = createCodexMcpStatus((servers) => told.push(servers), new Set());
  status.opened("t");
  status.note(note("t", "bad", { status: "failed", error: "No such file or directory (os error 2)" }));
  status.note(note("t", "oauth", { status: "failed", error: "token expired", failureReason: "reauthenticationRequired" }));
  status.note(note(null, "late", { status: "cancelled" }));
  assert.deepEqual(
    told.at(-1)!.map((s) => [s.name, s.state, s.error]),
    [
      ["bad", "failed", "No such file or directory (os error 2)"],
      ["oauth", "needs_auth", "token expired"],
      ["late", "failed", "MCP サーバーの起動が取りやめになりました"],
    ],
  );
});
