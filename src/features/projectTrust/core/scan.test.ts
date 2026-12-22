import { test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { FOUND_FILES_MAX } from "@shared/projectTrust/types";
import { scanWorkplace } from "./scan";

/** 作業場所にファイルを置く（相対パス → 中身） */
function workplace(files: Record<string, string>): string {
  const dir = tempDir();
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

test("置き場がなければ空（ルートの CLAUDE.md・AGENTS.md だけでは聞かない）", () => {
  const found = scanWorkplace(workplace({ "CLAUDE.md": "# x", "AGENTS.md": "# y", "GEMINI.md": "# z" }));
  assert.deepEqual(found, { places: [], hooks: [], mcps: [], plugins: [], unreadable: [], files: [], more_files: false });
});

test(".claude の中身が Claude Code の作る .cc-writes のフォルダだけなら、置き場がないものとみなす", () => {
  const dir = workplace({});
  fs.mkdirSync(path.join(dir, ".claude", ".cc-writes"), { recursive: true });
  assert.deepEqual(scanWorkplace(dir).places, []);
  // ほかの置き場は、これまでどおり数える
  fs.mkdirSync(path.join(dir, ".agents"));
  assert.deepEqual(scanWorkplace(dir).places, [".agents"]);
  // ほかのものが 1 つでもあれば（読み分けられない隠しファイルでも）数える
  fs.writeFileSync(path.join(dir, ".claude", ".unknown"), "x");
  assert.deepEqual(scanWorkplace(dir).places, [".claude", ".agents"]);
});

test("空の .claude・リンクの .claude・フォルダでない .cc-writes は、置き場として数える", () => {
  const empty = workplace({});
  fs.mkdirSync(path.join(empty, ".claude"));
  assert.deepEqual(scanWorkplace(empty).places, [".claude"]);

  const outside = workplace({});
  fs.mkdirSync(path.join(outside, ".cc-writes"));
  const linked = workplace({});
  fs.symlinkSync(outside, path.join(linked, ".claude"));
  assert.deepEqual(scanWorkplace(linked).places, [".claude"]);

  const inner = workplace({});
  fs.mkdirSync(path.join(inner, ".claude"));
  fs.symlinkSync(outside, path.join(inner, ".claude", ".cc-writes"));
  assert.deepEqual(scanWorkplace(inner).places, [".claude"]);

  assert.deepEqual(scanWorkplace(workplace({ ".claude/.cc-writes": "x" })).places, [".claude"]);
});

test("3 つの AI の置き場から、フック・MCP・プラグイン・そのほかのファイルを拾う", () => {
  const dir = workplace({
    ".claude/settings.json": JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo hi" }] }] }, enabledPlugins: { "p@m": true } }),
    ".claude/commands/review.md": "review",
    ".claude/worktrees/agent-1/README.md": "checkout",
    ".claude/.cc-writes": "x",
    ".mcp.json": JSON.stringify({ mcpServers: { db: { command: "node", args: ["db.mjs"] } } }),
    ".codex/config.toml": '[mcp_servers.search]\ncommand = "search-mcp"\n',
    ".agents/hooks.json": JSON.stringify({ mine: { SessionStart: [{ type: "command", command: "ws" }] } }),
    ".agents/mcp_config.json": JSON.stringify({ mcpServers: { tools: { serverUrl: "https://example.test" } } }),
    ".agents/plugins/helper/plugin.json": "{}",
    ".agents/plugins/helper/mcp_config.json": JSON.stringify({ mcpServers: { inner: { command: "inner" } } }),
  });
  const found = scanWorkplace(dir);
  assert.deepEqual(found.places, [".claude", ".mcp.json", ".codex", ".agents"]);
  assert.deepEqual(found.hooks.map((h) => [h.file, h.provider, h.event, h.command]), [
    [".claude/settings.json", "claude", "PreToolUse", "echo hi"],
    [".agents/hooks.json", "gemini", "SessionStart", "ws"],
  ]);
  assert.deepEqual(found.mcps.map((m) => [m.file, m.provider, m.name, m.command]), [
    [".mcp.json", "claude", "db", "node db.mjs"],
    [".codex/config.toml", "codex", "search", "search-mcp"],
    [".agents/mcp_config.json", "gemini", "tools", "https://example.test"],
    [".agents/plugins/helper/mcp_config.json", "gemini", "inner", "inner"],
  ]);
  assert.deepEqual(found.plugins.map((p) => [p.provider, p.name]), [["claude", "p@m"], ["gemini", "helper"]]);
  // 読んだ設定ファイル・隠しファイル・Claude Code のワークツリーは並べない
  assert.deepEqual(found.files, [".claude/commands/review.md", ".agents/plugins/helper/plugin.json"]);
  assert.deepEqual(found.unreadable, []);
});

test("設定が止めている MCP は数えない（Codex の enabled = false・Claude の設定の disabledMcpjsonServers。どの設定ファイルの分も足し合わせる）", () => {
  const found = scanWorkplace(
    workplace({
      ".mcp.json": JSON.stringify({ mcpServers: { a: { command: "a" }, b: { command: "b" }, c: { command: "c" } } }),
      ".claude/settings.json": JSON.stringify({ disabledMcpjsonServers: ["a"] }),
      ".claude/settings.local.json": JSON.stringify({ disabledMcpjsonServers: ["b"] }),
      ".codex/config.toml": '[mcp_servers.off]\ncommand = "off"\nenabled = false\n\n[mcp_servers.a]\ncommand = "a"\n',
    }),
  );
  assert.deepEqual(found.mcps.map((m) => [m.file, m.name]), [
    [".mcp.json", "c"],
    [".codex/config.toml", "a"],
  ]);
});

test("壊れた設定は読めないものとして並べ、ファイルが多ければ上限で止める", () => {
  const many = Object.fromEntries(Array.from({ length: FOUND_FILES_MAX + 5 }, (_, i) => [`.claude/skills/s${String(i).padStart(3, "0")}.md`, "x"]));
  const found = scanWorkplace(workplace({ ...many, ".mcp.json": "{ broken" }));
  assert.deepEqual(found.unreadable, [".mcp.json"]);
  assert.equal(found.files.length, FOUND_FILES_MAX);
  assert.equal(found.more_files, true);
});
