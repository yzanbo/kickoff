import { test } from "vitest";
import assert from "node:assert/strict";
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import { mcpPillOf, mcpRowsOf, type McpRow, type McpRowsInput } from "./mcpRows";
import { claudeMcp, decision } from "./testing";

const server = (name: string, patch: Partial<McpServerStatus> = {}): McpServerStatus => ({ name, scope: "project", state: "connected", error: null, ...patch });
const rows = (patch: Partial<McpRowsInput> = {}): McpRow[] => mcpRowsOf({ found: [claudeMcp("db"), claudeMcp("web")], decisions: [], stopped: [], servers: null, reports: true, ...patch });
const states = (list: McpRow[]) => list.map((r) => `${r.name}:${r.state}`);

test("AI を始める前は、作業場所の設定ファイルの名前だけ（まだ動かしていない。使わないにしたものは止めている。様子を知らせない AI は分からない）", () => {
  assert.deepEqual(states(rows()), ["db:not_started", "web:not_started"]);
  assert.deepEqual(rows()[0]!.place, ".mcp.json");
  assert.deepEqual(states(rows({ decisions: [decision(claudeMcp("web"), "skip")] })), ["db:not_started", "web:stopped"]);
  assert.deepEqual(states(rows({ reports: false })), ["db:unknown", "web:unknown"]);
});

test("AI が知らせた様子 → Kickoff が止めたもの → まだ知らせのない作業場所の MCP の順に、名前で 1 つずつ", () => {
  const list = rows({ servers: [server("db", { state: "failed", error: "spawn ENOENT" }), server("gmail", { scope: "claudeai", state: "needs_auth" })], stopped: [{ file: ".mcp.json", name: "web" }] });
  assert.deepEqual(states(list), ["db:failed", "gmail:needs_auth", "web:stopped"]);
  assert.equal(list[0]!.error, "spawn ENOENT");
  // 途中で起動したもの（止めたものの記録より AI の様子を使う）
  assert.deepEqual(states(rows({ servers: [server("web", { scope: "dynamic" })], stopped: [{ file: ".mcp.json", name: "web" }] })), ["web:connected", "db:not_started"]);
});

test("どこの設定か: 作業場所の MCP は設定ファイル、ほかは AI の言う範囲の言葉（言わなければ作業場所の外）", () => {
  const places = rows({ servers: [server("db"), server("web", { scope: "dynamic" }), server("db2", { scope: "user" }), server("x", { scope: "plugin" }), server("y", { scope: null }), server("db", { scope: "local" })] }).map((r) => r.place);
  assert.deepEqual(places, ["利用者の設定（このプロジェクトだけ）", ".mcp.json", "利用者の設定", "プラグイン", "作業場所の外の設定"]);
  // 範囲を言わない AI（Codex）は、作業場所の MCP と同じ名前なら設定ファイル
  assert.equal(rows({ servers: [server("db", { scope: null })] })[0]!.place, ".mcp.json");
});

test("ピル: MCP が 1 つもなければ出さない。失敗・ログインが要るはその数を赤く、止めているものは数を添える", () => {
  assert.equal(mcpPillOf([]), null);
  assert.deepEqual(mcpPillOf(rows()), { text: "MCP 2", trouble: false });
  assert.deepEqual(mcpPillOf(rows({ servers: [server("x")], stopped: [{ file: ".mcp.json", name: "web" }] })), { text: "MCP 3・1 つ止めている", trouble: false });
  assert.deepEqual(mcpPillOf(rows({ servers: [server("db", { state: "needs_auth" }), server("web", { state: "failed" })] })), { text: "MCP 2 つ失敗", trouble: true });
});
