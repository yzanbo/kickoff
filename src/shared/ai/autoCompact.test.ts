import assert from "node:assert/strict";
import { test } from "vitest";
import { fitAutoCompactTokens } from "./autoCompact";

test("fitAutoCompactTokens: 上限を渡せる AI ではそのまま、渡せない AI（Cursor）では既定に落とす", () => {
  for (const provider of ["claude", "codex", "gemini", "copilot"] as const) {
    assert.equal(fitAutoCompactTokens(provider, 200_000), 200_000);
    assert.equal(fitAutoCompactTokens(provider, null), null);
  }
  assert.equal(fitAutoCompactTokens("cursor", 200_000), null);
});
