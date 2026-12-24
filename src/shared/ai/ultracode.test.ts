import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "./types";
import { effectiveUltracode, ultracodeSupportOf } from "./ultracode";

const m = (value: string, more: Partial<ModelOption> = {}): ModelOption => ({ value, label: value, description: "", efforts: ["low", "high"], supports_auto_mode: true, supports_fast_mode: false, ...more });
const MODELS = [
  m("opus", { resolved_model: "claude-opus-5-5", efforts: ["low", "high", "xhigh", "max"] }),
  m("claude-opus-4-6", { efforts: ["low", "high", "max"] }),
  m("haiku", { resolved_model: "claude-haiku-4-5", efforts: [] }),
];

test("使えるかは、推論の深さ xhigh を持つモデルか（別名・モデルの ID・日付付きの ID のどれでも見る）", () => {
  for (const model of ["opus", "claude-opus-5-5", "claude-opus-5-5-20260901"]) assert.equal(ultracodeSupportOf("claude", MODELS, model), "supported", model);
  for (const model of ["claude-opus-4-6", "haiku", "claude-haiku-4-5"]) assert.equal(ultracodeSupportOf("claude", MODELS, model), "unsupported", model);
});

test("一覧にない・まだ届いていない・既定のモデルが分からないなら unknown。既定の印があればそのモデルで見る", () => {
  assert.equal(ultracodeSupportOf("claude", MODELS, "claude-new-9"), "unknown");
  assert.equal(ultracodeSupportOf("claude", [], "opus"), "unknown");
  assert.equal(ultracodeSupportOf("claude", MODELS, null), "unknown");
  assert.equal(ultracodeSupportOf("claude", [...MODELS, m("default", { is_default: true, efforts: ["xhigh"] })], null), "supported");
});

test("できることのない AI では、モデルに xhigh があっても使えない", () => {
  assert.equal(ultracodeSupportOf("codex", [m("gpt", { efforts: ["xhigh"] })], "gpt"), "unsupported");
});

test("効かせるのはオンのときだけで、使えないと分かっていれば外す。分からない間は効かせる", () => {
  assert.deepEqual((["supported", "unknown", "unsupported"] as const).map((s) => effectiveUltracode(s, true)), [true, true, false]);
  assert.equal(effectiveUltracode("supported", false), false);
});
