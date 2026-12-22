import assert from "node:assert/strict";
import { test } from "vitest";
import type { AutoCompactPoint } from "@shared/ai/autoCompact";
import { autoCompactView } from "./autoCompactView";

const at = (value: number | null, source: AutoCompactPoint["source"] = "measured", note: AutoCompactPoint["note"] = null): AutoCompactPoint => ({ at: value, source, note });
const M = 1_000_000;

test("位置と上限が分かれば、線と読み上げの文を出す。目安なら目安と書く", () => {
  assert.deepEqual(autoCompactView(at(367_000), { provider: "claude", tokens: null, window: M }), { markPct: 36.7, markText: "37%（367k トークン）で自動圧縮", line: "約 367k で圧縮" });
  const estimate = autoCompactView(at(800_000, "estimate"), { provider: "copilot", tokens: null, window: M });
  assert.deepEqual([estimate.markText, estimate.line], ["80%（800k トークン）で自動圧縮（目安）", "約 800k で圧縮（目安）"]);
});

test("上限が分からなければ線は出さず、位置の文だけにする", () => {
  assert.deepEqual(autoCompactView(at(367_000), { provider: "claude", tokens: null, window: null }), { markPct: null, markText: null, line: "約 367k で圧縮" });
  assert.deepEqual(autoCompactView(at(null, null), { provider: "gemini", tokens: null, window: M }), { markPct: null, markText: null, line: null });
});

test("注記があれば、選んだ量と実際の位置の違いの理由を出す", () => {
  const line = (point: AutoCompactPoint, provider: "claude" | "codex" | "copilot" = "claude") => autoCompactView(point, { provider, tokens: 500_000, window: 258_400 }).line;
  assert.equal(line(at(244_800, "setting", "capped"), "codex"), "設定 500k はモデルの上限に収まらないため、約 245k で圧縮します");
  assert.equal(line(at(267_000, "measured", "overridden")), "Claude Code の別の設定が優先されるため、約 267k で圧縮します");
  assert.equal(line(at(null, null, "disabled")), "Claude Code の設定で、自動圧縮が無効になっています");
  assert.equal(line(at(null, null, "pending")), "次のやり取りで反映");
  assert.equal(line(at(206_720, "estimate", "needs_model"), "copilot"), "モデルを選ぶと設定が効きます");
  assert.equal(line(at(206_720, "estimate", "unknown_limit"), "copilot"), "モデルの上限が分からないため既定で動作します");
});
