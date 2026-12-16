import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProviderStatus } from "@shared/ai/testing";
import type { ModelOption } from "@shared/ai/types";
import { applySuggestedBranch, askableProvidersOf, askDefaultLabelOf, initialBranchParts, sanitizeCustomEffort } from "./branchSuggestModel";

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

test("askDefaultLabelOf: 5 AI の読み込み中・失敗・1 プッシュ実効設定・非対応 effort の表示文を作る", () => {
  assert.equal(askDefaultLabelOf("codex", { loading: true }, []), "Codex · 読み込み中…");
  assert.equal(askDefaultLabelOf("codex", { loading: false, error: "timeout" }, []), "Codex · AI の既定に任せる");
  assert.equal(
    askDefaultLabelOf("gemini", { loading: false, data: { model: null, model_label: null, effort: null } }, []),
    "Gemini（Antigravity） · AI の既定に任せる",
  );
  assert.equal(
    askDefaultLabelOf("cursor", { loading: false, data: { model: null, model_label: null, effort: null } }, []),
    "Cursor · AI の既定に任せる",
  );
  assert.equal(
    askDefaultLabelOf("claude", { loading: false, data: { model: "haiku", model_label: "Haiku", effort: "low" } }, []),
    "Claude Code · Haiku · Low",
  );
  assert.equal(
    askDefaultLabelOf("copilot", { loading: false, data: { model: "gpt-mini", model_label: null, effort: null } }, [
      model("gpt-mini", { label: "GPT Mini 1.0" }),
    ]),
    "GitHub Copilot · GPT Mini 1.0",
  );
});

test("initialBranchParts & applySuggestedBranch: 接頭辞 8 候補・なしと重複回避後の suffix を整合させる", () => {
  assert.deepEqual(initialBranchParts(116, ["task/0116"], "task/"), {
    prefix: "task/",
    suffix: "0116-2",
    branch: "task/0116-2",
  });
  assert.deepEqual(initialBranchParts(116, ["0116"], null), {
    prefix: null,
    suffix: "0116-2",
    branch: "0116-2",
  });
  assert.deepEqual(
    applySuggestedBranch({ branch: "feature/0116-review", prefix: "feature/" }, ["feature/0116-review"]),
    { prefix: "feature/", suffix: "0116-review-2", branch: "feature/0116-review-2" },
  );
  assert.deepEqual(
    applySuggestedBranch({ branch: "release/0116-review", prefix: null }, ["release/0116-review"]),
    { prefix: null, suffix: "release/0116-review-2", branch: "release/0116-review-2" },
  );
});

test("sanitizeCustomEffort: モデル変更時に非対応の推論の深さだけ null に戻す", () => {
  const models = [
    model("m-low", { efforts: ["low", "medium"] }),
    model("m-high", { efforts: ["medium", "high"] }),
  ];
  assert.equal(sanitizeCustomEffort("high", "m-low", models), null);
  assert.equal(sanitizeCustomEffort("high", "m-high", models), "high");
  assert.equal(sanitizeCustomEffort("high", null, models), "high");
});
