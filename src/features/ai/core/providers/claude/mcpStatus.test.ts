import { test } from "vitest";
import assert from "node:assert/strict";
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import { until } from "@/foundation/core/testing/until";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { createMcpStatusWatcher, MCP_STATUS_POLL_MS } from "./mcpStatus";

/** Claude Code の MCP の様子（SDK の形）を返す偽の query */
function fakeQuery(initial: { name: string; status: string; scope?: string; source?: string; error?: string }[]) {
  const q = {
    list: initial,
    reads: 0,
    reconnected: [] as string[],
    mcpServerStatus: async () => {
      q.reads++;
      return q.list.map((s) => ({ ...s })) as never;
    },
    reconnectMcpServer: async (name: string) => void q.reconnected.push(name),
  };
  return q;
}

function setup(initial: Parameters<typeof fakeQuery>[0]) {
  const q = fakeQuery(initial);
  const clock = manualClock();
  const told: McpServerStatus[][] = [];
  const watcher = createMcpStatusWatcher(q, (servers) => told.push(servers), new Set(["kickoff_chat"]), { clock });
  return { q, clock, told, watcher };
}

test("Kickoff の道具と設定で止めたもの（disabled）は並べず、出どころ（なければ範囲）を設定の場所にする。同じ様子なら知らせ直さない", async () => {
  const { q, told, watcher } = setup([
    { name: "kickoff_chat", status: "connected", scope: "dynamic" },
    { name: "db", status: "failed", scope: "project", error: "spawn ENOENT" },
    { name: "gmail", status: "needs-auth", scope: "claudeai", source: "claudeai" },
    { name: "off", status: "disabled", scope: "local" },
  ]);
  watcher.refresh();
  await until(() => told.length === 1);
  assert.deepEqual(told[0], [
    { name: "db", scope: "project", state: "failed", error: "spawn ENOENT" },
    { name: "gmail", scope: "claudeai", state: "needs_auth", error: null },
  ]);
  watcher.refresh();
  await until(() => q.reads === 2);
  assert.equal(told.length, 1);
  watcher.stop();
});

test("つないでいる最中のものがあれば少し待って読み直し、つながったら読み直さない", async () => {
  const { q, clock, told, watcher } = setup([{ name: "db", status: "pending", scope: "project" }]);
  watcher.refresh();
  await until(() => told.length === 1 && clock.pending === 1);
  q.list = [{ name: "db", status: "connected", scope: "project" }];
  await clock.advance(MCP_STATUS_POLL_MS);
  await until(() => told.length === 2);
  assert.equal(told[1]![0]!.state, "connected");
  assert.equal(clock.pending, 0);
  watcher.stop();
});

test("つなぎ直す: すぐ「つないでいる最中」にして頼み、終わったら読み直す。知らない名前と止めたあとは頼まない", async () => {
  const { q, told, watcher } = setup([{ name: "db", status: "failed", scope: "project", error: "boom" }]);
  watcher.refresh();
  await until(() => told.length === 1);
  watcher.reconnect("nothing");
  q.list = [{ name: "db", status: "connected", scope: "project" }];
  watcher.reconnect("db");
  assert.deepEqual(told[1], [{ name: "db", scope: "project", state: "pending", error: null }]);
  await until(() => told.length === 3);
  assert.deepEqual(q.reconnected, ["db"]);
  assert.equal(told[2]![0]!.state, "connected");
  watcher.stop();
  watcher.reconnect("db");
  assert.deepEqual(q.reconnected, ["db"]);
});
