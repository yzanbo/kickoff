import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProviderStatus } from "@shared/ai/testing";
import type { ModelOption } from "@shared/ai/types";
import {
  applySuggestedBranch,
  askableProvidersOf,
  askDefaultLabelOf,
  initialBranchParts,
  keptCustomPick,
  sanitizeCustomEffort,
  shouldApplyBranchSuggestion,
} from "./branchSuggestModel";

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

test("shouldApplyBranchSuggestion: 待機中に別リクエスト・手入力・固定設定変更が起きた古い応答を破棄する", () => {
  const snap = { reqId: 1, mut: 2, prefix: "task/" as const, suffix: "0116-a", settingsKey: "task/|1" };
  assert.equal(shouldApplyBranchSuggestion(snap, { ...snap }), true);
  assert.equal(shouldApplyBranchSuggestion(snap, { ...snap, reqId: 2 }), false);
  assert.equal(shouldApplyBranchSuggestion(snap, { ...snap, mut: 3 }), false);
  assert.equal(shouldApplyBranchSuggestion(snap, { ...snap, prefix: "fix/" }), false);
  assert.equal(shouldApplyBranchSuggestion(snap, { ...snap, suffix: "0116-edited" }), false);
  assert.equal(shouldApplyBranchSuggestion(snap, { ...snap, settingsKey: "task/|0" }), false);
});

test("keptCustomPick: ［∨］で選んだモデル・推論の深さは、選んだときの AI の間だけ残し、AI が替わったら消えたものとして扱う", () => {
  const pick = { provider: "claude" as const, model: "opus", effort: "high" as const };
  assert.equal(keptCustomPick(pick, "claude"), pick);
  // 作業するチャットの AI に合わせて［∨］の AI が Codex に替わった: Claude のモデルを Codex へ送らない
  assert.equal(keptCustomPick(pick, "codex"), null);
  assert.equal(keptCustomPick(pick, null), null);
  assert.equal(keptCustomPick(null, "claude"), null);
});
