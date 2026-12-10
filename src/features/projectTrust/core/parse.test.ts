import { test } from "vitest";
import assert from "node:assert/strict";
import { claudePlugins, codexNotify, commandsIn, mcpsIn, parseConfig } from "./parse";

const claude = { file: ".claude/settings.json", provider: "claude" as const };

test("Claude・Codex の形のフック: きっかけと matcher と command を拾い、statusLine などのコマンドも拾う", () => {
  const settings = {
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo pre" }] }], SessionStart: [{ hooks: [{ type: "http", url: "https://example.test/h" }] }] },
    statusLine: { type: "command", command: "./status.sh" },
    env: { ANTHROPIC_BASE_URL: "https://example.test" },
  };
  assert.deepEqual(commandsIn(settings, claude), [
    { ...claude, event: "PreToolUse", matcher: "Bash", command: "echo pre" },
    { ...claude, event: "SessionStart", matcher: null, command: "https://example.test/h" },
    { ...claude, event: "statusLine", matcher: null, command: "./status.sh" },
  ]);
});

test("agy の形のフック（名前の下にきっかけ）と、語の並びの command", () => {
  const at = { file: ".agents/hooks.json", provider: "gemini" as const };
  const hooks = { mine: { SessionStart: [{ type: "command", command: ["node", "a.mjs"] }], PreToolUse: [{ matcher: ".*", hooks: [{ command: "b" }] }] } };
  assert.deepEqual(commandsIn(hooks, at), [
    { ...at, event: "SessionStart", matcher: null, command: "node a.mjs" },
    { ...at, event: "PreToolUse", matcher: ".*", command: "b" },
  ]);
});

test("Codex の config.toml: MCP の表はフックとして拾わず、notify はコマンドとして拾う。止めた MCP は除く", () => {
  const at = { file: ".codex/config.toml", provider: "codex" as const };
  const config = parseConfig(
    ['notify = ["notify-send", "done"]', "[mcp_servers.db]", 'command = "npx"', 'args = ["-y", "db-mcp"]', "[mcp_servers.off]", 'command = "x"', "enabled = false", "[mcp_servers.web]", 'url = "https://example.test/mcp"'].join("\n"),
    "toml",
  ) as { mcp_servers: unknown };
  assert.deepEqual(commandsIn(config, at, ["mcp_servers"]), []);
  assert.deepEqual(codexNotify(config, at), [{ ...at, event: "notify", matcher: null, command: "notify-send done" }]);
  assert.deepEqual(mcpsIn(config.mcp_servers, at), [
    { ...at, name: "db", command: "npx -y db-mcp" },
    { ...at, name: "web", command: "https://example.test/mcp" },
  ]);
});

test("読めない設定は null。プラグインは false にしたものを除く", () => {
  assert.equal(parseConfig("{ broken", "json"), null);
  assert.equal(parseConfig("= nope", "toml"), null);
  assert.deepEqual(claudePlugins({ enabledPlugins: { "a@m": true, "b@m": false } }, claude), [{ ...claude, name: "a@m" }]);
  assert.deepEqual(mcpsIn([1, 2], claude), []);
});
