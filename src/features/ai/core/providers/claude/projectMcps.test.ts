// 作業場所の .mcp.json の MCP を止める名前と、途中で起動するときの変数の開き方（Claude Code と同じ ${VAR}・${VAR:-既定}）
import assert from "node:assert/strict";
import { test } from "vitest";
import { expandVars, mcpjsonNames } from "./projectMcps";

test("止める名前は .mcp.json のものだけを 1 つずつ", () => {
  assert.deepEqual(
    mcpjsonNames([
      { file: ".mcp.json", name: "db" },
      { file: ".codex/config.toml", name: "web" },
      { file: ".mcp.json", name: "db" },
    ]),
    ["db"],
  );
  assert.deepEqual(mcpjsonNames(), []);
});

test("変数: ある変数は値に、ない変数は既定に、既定もなければそのまま残す", () => {
  assert.equal(expandVars("${A}-${B:-b}-${C}-${A:-x}", { A: "a" }), "a-b-${C}-a");
  assert.equal(expandVars("$A ${ not}", { A: "a" }), "$A ${ not}");
});
