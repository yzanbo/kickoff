import assert from "node:assert/strict";
import { test } from "vitest";
import { PROVIDER_IDS } from "@shared/settings/types";
import { AUTO_COMPACT_CHOICES, AUTO_COMPACT_TOKENS_MAX, AUTO_COMPACT_TOKENS_MIN, autoCompactChoiceAt, autoCompactPoint, fitAutoCompactTokens, type AutoCompactFacts } from "./autoCompact";
import { providerCan } from "./providers";

const M = 1_000_000;
const point = (provider: AutoCompactFacts["provider"], facts: Partial<AutoCompactFacts> = {}) => {
  const { at, source, note } = autoCompactPoint({ provider, tokens: null, window: M, model: "m", limit: M, measured: null, ...facts });
  return [at, source, note];
};
const measured = (window: number, threshold: number | null = window - 33_000, enabled = true) => ({ window, threshold, enabled });

test("fitAutoCompactTokens: 上限を渡せる AI ではそのまま、渡せない AI（Cursor）では既定に落とす", () => {
  for (const provider of ["claude", "codex", "gemini", "copilot"] as const) {
    assert.equal(fitAutoCompactTokens(provider, 200_000), 200_000);
    assert.equal(fitAutoCompactTokens(provider, null), null);
  }
  assert.equal(fitAutoCompactTokens("cursor", 200_000), null);
});

test("位置の決まりがあるのは、上限を渡せる AI だけ（片方だけ足したら落ちる）", () => {
  for (const provider of PROVIDER_IDS) assert.equal(point(provider, { tokens: 200_000 })[0] !== null, providerCan(provider, "auto_compact_window"), provider);
  assert.deepEqual(point("cursor"), [null, null, null]);
});

test("選択肢は小さい順で、受け付ける範囲に入る", () => {
  assert.deepEqual([...AUTO_COMPACT_CHOICES].sort((a, b) => a - b), [...AUTO_COMPACT_CHOICES]);
  assert.ok(AUTO_COMPACT_CHOICES.every((n) => n >= AUTO_COMPACT_TOKENS_MIN && n <= AUTO_COMPACT_TOKENS_MAX));
});

test("Claude Code: 実測があればその位置。既定なら、実測の枠がモデルの上限より小さくても注記しない", () => {
  assert.deepEqual(point("claude", { measured: measured(400_000) }), [367_000, "measured", null]);
  assert.deepEqual(point("claude", { measured: measured(400_000), window: null }), [367_000, "measured", null]);
  assert.deepEqual(point("claude", { measured: measured(400_000, null) }), [367_000, "measured", null]);
  assert.deepEqual(point("claude", { measured: measured(200_000), tokens: 200_000 }), [167_000, "measured", null]);
  assert.deepEqual(point("claude", { measured: measured(200_000), tokens: 500_000, window: 200_000 }), [167_000, "measured", "capped"]);
  assert.deepEqual(point("claude", { measured: measured(300_000), tokens: 200_000 }), [267_000, "measured", "overridden"]);
  assert.deepEqual(point("claude", { measured: measured(400_000, 367_000, false), tokens: 200_000 }), [null, null, "disabled"]);
});

test("Claude Code: 実測がなければ選んだ量から計算し、既定か上限が分からない間は次のやり取りを待つ", () => {
  assert.deepEqual(point("claude", { tokens: 200_000 }), [167_000, "setting", null]);
  assert.deepEqual(point("claude", { tokens: 500_000, window: 200_000 }), [167_000, "setting", "capped"]);
  assert.deepEqual(point("claude", { tokens: 200_000, window: null }), [null, null, "pending"]);
  assert.deepEqual(point("claude"), [null, null, "pending"]);
});

test("Codex: 知らされた上限の 18/19 に収め、既定はそこを目安にする", () => {
  const window = 258_400;
  assert.deepEqual(point("codex", { window }), [244_800, "estimate", null]);
  assert.deepEqual(point("codex", { window, tokens: 200_000 }), [200_000, "setting", null]);
  assert.deepEqual(point("codex", { window, tokens: 500_000 }), [244_800, "setting", "capped"]);
  assert.deepEqual(point("codex", { window: null, tokens: 200_000 }), [null, null, null]);
});

test("Gemini（agy）: 上限に収め、既定の位置は出さない", () => {
  assert.deepEqual(point("gemini"), [null, null, null]);
  assert.deepEqual(point("gemini", { tokens: 200_000 }), [200_000, "setting", null]);
  assert.deepEqual(point("gemini", { tokens: M, window: 200_000 }), [200_000, "setting", "capped"]);
  assert.deepEqual(point("gemini", { tokens: 200_000, window: null }), [null, null, null]);
});

test("Copilot: モデルの一覧の上限の 94% に収め、渡せないときは理由と既定の目安", () => {
  assert.deepEqual(point("copilot"), [800_000, "estimate", null]);
  assert.deepEqual(point("copilot", { tokens: 200_000 }), [200_000, "setting", null]);
  assert.deepEqual(point("copilot", { tokens: M }), [940_000, "setting", "capped"]);
  assert.deepEqual(point("copilot", { tokens: 200_000, model: null }), [800_000, "estimate", "needs_model"]);
  assert.deepEqual(point("copilot", { tokens: 200_000, limit: undefined }), [null, null, null]);
  assert.deepEqual(point("copilot", { tokens: 200_000, limit: null }), [800_000, "estimate", "unknown_limit"]);
  assert.deepEqual(point("copilot", { tokens: 200_000, limit: null, window: null }), [null, null, "unknown_limit"]);
});

test("計算した位置は、モデルの上限を超えない", () => {
  for (const provider of PROVIDER_IDS) {
    for (const window of [128_000, 200_000, M]) {
      for (const tokens of [null, ...AUTO_COMPACT_CHOICES]) assert.ok((autoCompactPoint({ provider, tokens, window, model: "m", limit: window, measured: null }).at ?? 0) <= window);
    }
  }
});

test("選択肢に添える位置は、選んだ量より手前で始まる Claude Code だけ", () => {
  assert.equal(autoCompactChoiceAt("claude", 200_000, null), 167_000);
  assert.equal(autoCompactChoiceAt("claude", 500_000, 200_000), 167_000);
  assert.equal(autoCompactChoiceAt("codex", 200_000, 258_400), null);
});
