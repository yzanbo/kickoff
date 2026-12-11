import { test } from "vitest";
import assert from "node:assert/strict";
import { awaitsAnswer, foundSections, foundSummary, mcpKey, pendingMcps, skippedMcps, startHoldOf, stoppedMcpsOf, trustConfirmOf, type TrustInput } from "./found";
import { claudeMcp, decision, foundConfig } from "./testing";

const codexMcp = claudeMcp("db", { file: ".codex/config.toml", provider: "codex" });
const input = (patch: Partial<TrustInput> = {}): TrustInput => ({ trust: "trusted", found: foundConfig({ places: [".mcp.json"], mcps: [claudeMcp("db"), codexMcp] }), decisions: [], provider: "claude", stopsEach: true, ...patch });

test("未確認は置き場があるときだけ聞き、信頼していないなら AI を使えないと知らせる", () => {
  assert.deepEqual(trustConfirmOf(input({ trust: null })), { kind: "ask" });
  assert.equal(trustConfirmOf(input({ trust: null, found: foundConfig() })), null);
  assert.deepEqual(trustConfirmOf(input({ trust: "untrusted", found: foundConfig() })), { kind: "untrusted" });
});

test("増えた MCP はチャットの AI の設定ファイルのものだけを聞く（同じ名前でも別の AI の設定は別の MCP）", () => {
  const answeredForCodex = input({ decisions: [decision(codexMcp)] });
  assert.deepEqual(pendingMcps(answeredForCodex.found, answeredForCodex.decisions, "claude"), [claudeMcp("db")]);
  assert.deepEqual(trustConfirmOf(answeredForCodex), { kind: "new_mcps", mcps: [claudeMcp("db")], started: false });
  assert.deepEqual(trustConfirmOf(answeredForCodex, new Set([mcpKey(claudeMcp("db"))])), { kind: "new_mcps", mcps: [claudeMcp("db")], started: true });
  assert.equal(trustConfirmOf(input({ decisions: [decision(claudeMcp("db"))] })), null);
});

test("使わないにした MCP は、1 つずつ止められない AI でだけ知らせ、止められる AI は止めて始める", () => {
  const skipped = input({ decisions: [decision(claudeMcp("db"), "skip")] });
  assert.deepEqual(skippedMcps(skipped.found, skipped.decisions, "claude"), [claudeMcp("db")]);
  assert.equal(trustConfirmOf(skipped), null);
  assert.deepEqual(trustConfirmOf({ ...skipped, stopsEach: false }), { kind: "skipped_mcps", mcps: [claudeMcp("db")] });
});

test("止めて始める MCP: 止められる AI の、まだ答えていない・使わないにしたその AI の MCP（使うと答えたもの・止められない AI・信頼の前は空）", () => {
  const web = claudeMcp("web");
  const found = foundConfig({ places: [".mcp.json"], mcps: [claudeMcp("db"), web, claudeMcp("gh"), codexMcp] });
  const decided = input({ found, decisions: [decision(web, "skip"), decision(claudeMcp("gh"))] });
  assert.deepEqual(stoppedMcpsOf(decided), [claudeMcp("db"), web]);
  assert.deepEqual(stoppedMcpsOf({ ...decided, stopsEach: false }), []);
  assert.deepEqual(stoppedMcpsOf({ ...decided, trust: null }), []);
});

test("始めさせない理由: 増えた MCP は止められる AI なら理由にしない。回答待ちにするのは聞くものだけ", () => {
  assert.equal(startHoldOf(input()), null);
  assert.equal(startHoldOf(input({ stopsEach: false })), "new_mcps");
  assert.equal(startHoldOf(input({ trust: null })), "ask");
  assert.equal(startHoldOf(input({ trust: "untrusted" })), "untrusted");
  assert.deepEqual(
    (["ask", "untrusted", "new_mcps", "skipped_mcps"] as const).filter(awaitsAnswer),
    ["ask", "new_mcps"],
  );
});

test("一覧の要約: きっかけが 1 つならその名前、コマンド・MCP・プラグイン・ファイルを数え、空なら置き場の名前", () => {
  const hook = { file: ".claude/settings.json", provider: "claude" as const, event: "PreToolUse", matcher: "Bash", command: "echo" };
  assert.equal(foundSummary(foundConfig({ places: [".claude"], hooks: [hook, hook], mcps: [claudeMcp("db")] })), "PreToolUse のフック 2 つ・MCP サーバー 1 つ");
  const many = foundConfig({ hooks: [hook, { ...hook, event: "SessionStart" }, { ...hook, event: "statusLine" }], plugins: [{ file: ".claude/settings.json", provider: "claude", name: "p@m" }], files: Array.from({ length: 12 }, (_, i) => `f${i}`), more_files: true, unreadable: [".mcp.json"] });
  assert.equal(foundSummary(many), "フック 2 つ・コマンド 1 つ・プラグイン 1 つ・そのほかのファイル 12 個以上・読めない設定ファイル 1 つ");
  assert.equal(foundSummary(foundConfig({ places: [".claude", ".agents"] })), ".claude・.agents（中身なし）");
});

test("見つけたものの一覧: 種類ごとに、フックはきっかけと条件・コマンドは全文・MCP は名前と設定ファイル（空の種類は出さない）", () => {
  const found = foundConfig({
    places: [".claude", ".mcp.json"],
    hooks: [
      { file: ".claude/settings.json", provider: "claude", event: "PreToolUse", matcher: "Bash", command: "node guard.mjs" },
      { file: ".claude/settings.json", provider: "claude", event: "statusLine", matcher: null, command: "sh status.sh" },
    ],
    mcps: [claudeMcp("db")],
    files: [".claude/skills/a/SKILL.md"],
    more_files: true,
  });
  assert.deepEqual(foundSections(found), [
    { title: "フック", rows: [{ head: "PreToolUse（Bash）", code: "node guard.mjs", file: ".claude/settings.json" }] },
    { title: "決まった時に動くコマンド", rows: [{ head: "statusLine", code: "sh status.sh", file: ".claude/settings.json" }] },
    { title: "MCP サーバー", rows: [{ head: "db", code: "node db.mjs", file: ".mcp.json" }] },
    { title: "そのほかのファイル", rows: [{ head: ".claude/skills/a/SKILL.md", code: null, file: null }, { head: "ほかにもあります", code: null, file: null }] },
  ]);
  assert.deepEqual(foundSections(foundConfig()), []);
});
