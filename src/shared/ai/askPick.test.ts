import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProviderStatus } from "./testing";
import type { ModelOption } from "./types";
import { askableProvidersOf, askPickOptions, keptCustomPick, sanitizeCustomEffort } from "./askPick";

const model = (value: string, patch: Partial<ModelOption> = {}): ModelOption => ({
  value,
  label: value,
  description: "",
  efforts: [],
  supports_auto_mode: false,
  supports_fast_mode: null,
  ...patch,
});

test("askableProvidersOf: capabilities に ask を含む AI のみを返す", () => {
  const statuses = [
    makeProviderStatus("claude", { capabilities: ["ask", "models"] }),
    makeProviderStatus("codex", { capabilities: ["ask", "models"] }),
    makeProviderStatus("gemini", { capabilities: ["ask", "models"] }),
    makeProviderStatus("copilot", { capabilities: ["ask", "models"] }),
    makeProviderStatus("cursor", { capabilities: [] }),
  ];
  assert.deepEqual(askableProvidersOf(statuses), ["claude", "codex", "gemini", "copilot"]);
  assert.deepEqual(askableProvidersOf(undefined), []);
});

test("sanitizeCustomEffort: モデル変更時に非対応の推論の深さだけ null に戻す", () => {
  const models = [model("m-low", { efforts: ["low", "medium"] }), model("m-high", { efforts: ["medium", "high"] })];
  assert.equal(sanitizeCustomEffort("high", "m-low", models), null);
  assert.equal(sanitizeCustomEffort("high", "m-high", models), "high");
  assert.equal(sanitizeCustomEffort("high", null, models), "high");
});

test("keptCustomPick: 選んだモデル・推論の深さは、選んだときの AI の間だけ残し、AI が替わったら消えたものとして扱う", () => {
  const pick = { provider: "claude" as const, model: "opus", effort: "high" as const };
  assert.equal(keptCustomPick(pick, "claude"), pick);
  // 頼む欄の AI に合わせて選ぶ AI が Codex に替わった: Claude のモデルを Codex へ送らない
  assert.equal(keptCustomPick(pick, "codex"), null);
  assert.equal(keptCustomPick(pick, null), null);
  assert.equal(keptCustomPick(null, "claude"), null);
});

test("askPickOptions: モデルを選べる AI は選んだものを、選べない AI は AI の既定（null）を渡す", () => {
  assert.deepEqual(askPickOptions("claude", { model: "opus", effort: "high" }), { modelId: "opus", effort: "high" });
  assert.deepEqual(askPickOptions("claude", null), { modelId: null, effort: null });
  assert.deepEqual(askPickOptions("cursor", { model: "x", effort: "high" }), { modelId: null, effort: null });
});
