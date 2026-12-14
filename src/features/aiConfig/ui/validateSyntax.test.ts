import assert from "node:assert/strict";
import { test } from "vitest";
import { validateConfigSyntax } from "./validateSyntax";

test("validateConfigSyntax: JSON の誤りを検知し、JSONC のコメントと末尾カンマは通す", () => {
  assert.equal(validateConfigSyntax('{"a": 1}', "json"), null);
  const err = validateConfigSyntax('{\n  "a": 1,\n}', "json");
  assert.ok(err !== null);

  const jsonc = '{\n  // コメント\n  "a": 1,\n  /* ブロック */\n  "b": "http://example.com",\n}';
  assert.equal(validateConfigSyntax(jsonc, "jsonc"), null);
  assert.ok(validateConfigSyntax('{\n  "a": \n}', "jsonc") !== null);
});

test("validateConfigSyntax: TOML の空と正常値を通し、壊れた TOML は行番号つきで誤りを返す", () => {
  assert.equal(validateConfigSyntax("", "toml"), null);
  assert.equal(validateConfigSyntax('model = "gpt-5"\n[mcp_servers.a]\ncommand = "node"\n', "toml"), null);
  const err = validateConfigSyntax('model = "gpt-5"\nbroken = [1, 2\n', "toml");
  assert.ok(err !== null);
  assert.ok(err.line !== null && err.line >= 2);
});
