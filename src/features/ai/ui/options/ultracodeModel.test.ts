import assert from "node:assert/strict";
import { test } from "vitest";
import { modelPlaceKey, modelPlaceOf } from "./modelPlace";
import { ultracodeViewOf, WORKFLOW_SIZE_OPTIONS, workflowSizeHint } from "./ultracodeModel";

test("ultracodeViewOf: 使えないときは理由を出して押せなくし、オンのままならオフにだけはできる", () => {
  const model = "このモデルは対応していません";
  const workflow = "ワークフローが無効になっています";
  assert.deepEqual(ultracodeViewOf({ support: "unsupported", on: false, available: null }), { block: model, canToggle: false, showSize: false });
  assert.deepEqual(ultracodeViewOf({ support: "unsupported", on: true, available: null }), { block: model, canToggle: true, showSize: false });
  assert.deepEqual(ultracodeViewOf({ support: "supported", on: false, available: false }), { block: workflow, canToggle: false, showSize: false });
  assert.deepEqual(ultracodeViewOf({ support: "supported", on: true, available: false }), { block: workflow, canToggle: true, showSize: false });
});

test("ultracodeViewOf: 聞いている途中・聞けなかった・一覧にないモデルでは、使えるままにする。規模はオンのときだけ出す", () => {
  for (const [support, available] of [["supported", true], ["supported", null], ["unknown", null], ["unknown", false]] as const) {
    assert.deepEqual(ultracodeViewOf({ support, on: false, available }), { block: null, canToggle: true, showSize: false });
    assert.deepEqual(ultracodeViewOf({ support, on: true, available }), { block: null, canToggle: true, showSize: true });
  }
});

test("規模の選択肢は、既定から小さい順に並べ、選んだ規模の数の目安を言う", () => {
  assert.deepEqual(WORKFLOW_SIZE_OPTIONS.map((o) => o.label), ["既定", "小", "中", "大", "目安なし"]);
  assert.equal(workflowSizeHint(null), "Claude Code の設定に従う");
  assert.equal(workflowSizeHint("large"), "サブエージェント 50 未満が目安");
});

test("modelPlaceKey: モデル・作業場所を省いた key からも、同じ聞く先に戻せる", () => {
  for (const place of [{ projectId: 3, model: "claude-opus-5-5", worktree: "/work/ツリー 1" }, { projectId: 3, model: null, worktree: undefined }]) {
    assert.deepEqual(modelPlaceOf(modelPlaceKey(place)), place);
  }
});
