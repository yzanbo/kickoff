import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { EFFORT_LEVELS, type EffortLevel } from "@shared/settings/types";
import { effectiveFastMode, effortsFor, fastSupportOf, groupModels, modelDisplayName, modelOptionLabel, splitModelLabel } from "./models";

const m = (value: string, label: string): ModelOption => ({ value, label, description: "", efforts: [], supports_auto_mode: true, supports_fast_mode: false });

test("Fast の対応情報があるときだけ操作可能。取得中・取得不能と非対応は分け、非対応 AI は常に unsupported", () => {
  const model = m("opus", "Opus");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: true }, false, "claude"), "supported");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: true }, false, "codex"), "supported");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: true }, false, "gemini"), "unsupported");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: true }, false, "copilot"), "unsupported");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: true }, false, "cursor"), "unsupported");
  assert.equal(fastSupportOf(undefined, true, "gemini"), "unsupported");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: false }, false), "unsupported");
  assert.equal(fastSupportOf(undefined, true), "loading");
  assert.equal(fastSupportOf(undefined, false), "unknown");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: null }, false), "unknown");
  assert.equal(fastSupportOf({ ...model, supports_fast_mode: null }, true), "loading");
  // 見せて送る値は、対応が確かなときだけ選んだ値（取得中・分からない・非対応はオフ）
  assert.deepEqual(
    (["supported", "unsupported", "loading", "unknown"] as const).map((s) => [effectiveFastMode(s, true), effectiveFastMode(s, false)]),
    [[true, false], [false, false], [false, false], [false, false]],
  );
});

test("モデルをファミリーごとにまとめ、Fable → Opus → Sonnet → Haiku、新しいバージョン順に並べる", () => {
  const groups = groupModels([
    m("opus", "Opus 5.5"),
    m("fable", "Fable 5.1"),
    m("haiku", "Haiku 5.5"),
    m("claude-opus-4-8", "Opus 4.8"),
    m("claude-fable-5", "Fable 5"),
    m("claude-opus-5", "Opus 5"),
    m("sonnet", "Sonnet 5.5"),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.family, g.items.map((i) => i.version)]),
    [
      ["Fable", ["5.1", "5.0"]],
      ["Opus", ["5.5", "5.0", "4.8"]],
      ["Sonnet", ["5.5"]],
      ["Haiku", ["5.5"]],
    ],
  );
});

test("Codex は Astra → Sol → Terra → Luna にまとめ、各系統を新しい世代順に並べる", () => {
  const sol = { ...m("gpt-6.1-sol", "GPT-6.1-Sol"), description: "Latest workhorse model." };
  const groups = groupModels([
    sol,
    m("gpt-6-astra", "GPT-6-Astra"),
    m("gpt-6.1-terra", "GPT-6.1 Terra"),
    m("gpt-6-sol", "GPT-6-Sol"),
    m("gpt-6-luna", "GPT-6-Luna"),
    m("gpt-6.1-astra", "GPT-6.1-Astra"),
  ]);
  assert.deepEqual(groups.map((g) => [g.family, g.items.map((i) => [i.value, i.version])]), [
    ["Astra", [["gpt-6.1-astra", "6.1"], ["gpt-6-astra", "6.0"]]],
    ["Sol", [["gpt-6.1-sol", "6.1"], ["gpt-6-sol", "6.0"]]],
    ["Terra", [["gpt-6.1-terra", "6.1"]]],
    ["Luna", [["gpt-6-luna", "6.0"]]],
  ]);
  assert.equal(groups[1].items[0].description, sol.description);
});

test("Codex の名前はハイフン・空白・大文字小文字に対応し、未知の系統や派生モデルは名前を残す", () => {
  assert.deepEqual(splitModelLabel("GPT-6.1-Sol"), { family: "Sol", version: "6.1" });
  assert.deepEqual(splitModelLabel("GPT-6.1 Terra"), { family: "Terra", version: "6.1" });
  assert.deepEqual(splitModelLabel("gpt-6-astra"), { family: "Astra", version: "6.0" });
  for (const label of ["GPT-6.1-Sol-preview", "GPT-6-NewFamily", "GPT-6", "Custom model"]) {
    assert.deepEqual(splitModelLabel(label), { family: label, version: "" });
  }
  assert.equal(modelDisplayName([m("gpt-6.1-sol", "GPT-6.1-Sol")], "gpt-6.1-sol"), "Sol 6.1");
});

test("バージョンは小数ではなく各桁の数字で比較し、表記違いの同一世代は最初の選択肢を残す", () => {
  const groups = groupModels([
    m("sol-6-9", "GPT-6.9-Sol"),
    m("sol-6-10", "GPT-6.10-Sol"),
    m("sol-6-10-alias", "GPT-6.10 Sol"),
    m("sol-6", "GPT-6-Sol"),
  ]);
  assert.deepEqual(groups.map((g) => [g.family, g.items.map((i) => [i.value, i.version])]), [
    ["Sol", [["sol-6-10", "6.10"], ["sol-6-9", "6.9"], ["sol-6", "6.0"]]],
  ]);
});

test("閉じた状態の表示名と、名前の分解", () => {
  assert.deepEqual(splitModelLabel("Fable 5"), { family: "Fable", version: "5.0" });
  assert.equal(modelDisplayName([m("opus", "Opus 5.5")], "opus"), "Opus 5.5");
  assert.equal(modelDisplayName([], "opus"), "opus");
});

test("モデルの名前は、一覧が届いていれば「既定」、届くまでは「読み込み中…」", () => {
  assert.equal(modelDisplayName([{ ...m("gpt-6-luna", "GPT-6 Luna"), is_default: true }], null), "既定");
  assert.equal(modelDisplayName([], null), "読み込み中…");
});

test("Gemini は系統ごとにまとめて性能順に並べ、混ざる Claude は後ろに並べる", () => {
  const groups = groupModels([
    m("gemini-4-hydrogen", "Gemini 4 Hydrogen"),
    m("claude-sonnet-5-5", "Claude Sonnet 5.5"),
    m("gemini-pro-orchestrator-argon", "Orchestrator (Argon)"),
    m("gemini-4-neon", "Gemini 4 Neon"),
    m("gemini-pro-orchestrator", "Orchestrator (Carbon)"),
    m("claude-opus-5-5", "Claude Opus 5.5"),
    m("gemini-4-carbon", "Gemini 4 Carbon"),
    m("gemini-pro-orchestrator-neon", "Orchestrator (Neon)"),
    m("gemini-4-1-neon", "Gemini 4.1 Neon"),
    m("gemini-4-flash", "Gemini 4 Flash"),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.family, g.items.map((i) => [i.version, i.label])]),
    [
      ["Carbon", [["4.0", "Carbon 4.0"]]],
      ["Neon", [["4.1", "Neon 4.1"], ["4.0", "Neon 4.0"]]],
      ["Hydrogen", [["4.0", "Hydrogen 4.0"]]],
      ["Flash", [["4.0", "Flash 4.0"]]],
      ["Orchestrator", [["(Carbon)", "Orchestrator (Carbon)"], ["(Neon)", "Orchestrator (Neon)"], ["(Argon)", "Orchestrator (Argon)"]]],
      ["Claude Opus", [["5.5", "Claude Opus 5.5"]]],
      ["Claude Sonnet", [["5.5", "Claude Sonnet 5.5"]]],
    ],
  );
});

test("Orchestrator 内の系統は既知の性能順で並び、未知の系統は元の順を保つ", () => {
  const groups = groupModels([
    m("orch-beta", "Orchestrator (Beta)"),
    m("orch-argon", "Orchestrator (Argon)"),
    m("orch-alpha", "Orchestrator (Alpha)"),
    m("orch-hydrogen", "Orchestrator (Hydrogen)"),
    m("orch-neon", "Orchestrator (Neon)"),
    m("orch-carbon", "Orchestrator (Carbon)"),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.family, g.items.map((i) => i.version)]),
    [["Orchestrator", ["(Carbon)", "(Neon)", "(Hydrogen)", "(Argon)", "(Beta)", "(Alpha)"]]],
  );
});

test("Gemini・Orchestrator の名前の分解と、未知表記のフォールバックおよび表示名", () => {
  assert.deepEqual(splitModelLabel("gemini-4-neon"), { family: "Neon", version: "4.0" });
  assert.deepEqual(splitModelLabel("Gemini 4.1 Carbon"), { family: "Carbon", version: "4.1" });
  assert.deepEqual(splitModelLabel("Gemini 2.5 Pro"), { family: "Pro", version: "2.5" });
  assert.deepEqual(splitModelLabel("orchestrator (neon)"), { family: "Orchestrator", version: "(Neon)" });
  assert.deepEqual(splitModelLabel("Orchestrator (Flash-Lite)"), { family: "Orchestrator", version: "(Flash-Lite)" });
  for (const label of ["Gemini 4 Neon Preview", "Gemini 4 NewFamily", "Orchestrator ()", "Orchestrator"]) {
    assert.deepEqual(splitModelLabel(label), { family: label, version: "" });
  }
  const models = [
    m("gemini-4-neon", "Gemini 4 Neon"),
    m("gemini-pro-orchestrator-neon", "Orchestrator (Neon)"),
    m("claude-opus-5-5", "Claude Opus 5.5"),
  ];
  assert.equal(modelDisplayName(models, "gemini-4-neon"), "Neon 4.0");
  assert.equal(modelDisplayName(models, "gemini-pro-orchestrator-neon"), "Orchestrator (Neon)");
  assert.equal(modelDisplayName(models, "claude-opus-5-5"), "Claude Opus 5.5");
});

test("設定欄の選択肢表記は説明の有無と世代の有無で崩れない", () => {
  assert.equal(modelOptionLabel({ version: "5.5", label: "Opus 5.5", description: "最も高い性能" }), "5.5 — 最も高い性能");
  assert.equal(modelOptionLabel({ version: "", label: "Custom model", description: "カスタム説明" }), "Custom model — カスタム説明");
  assert.equal(modelOptionLabel({ version: "4.0", label: "Neon 4.0", description: "" }), "Neon 4.0");
  assert.equal(modelOptionLabel({ version: "", label: "Custom model", description: "" }), "Custom model");
});

test("選べる推論の深さ: モデルが分かればその深さ。分からなければその AI のどれかのモデルが持つもの（ほかの AI だけの深さは出さない）、一覧もなければすべて", () => {
  const opt = (efforts: EffortLevel[]): ModelOption => ({ value: "x", label: "x", description: "", efforts, supports_auto_mode: true, supports_fast_mode: false });
  const claude = [opt(["low", "high"]), opt(["low", "medium", "max"]), opt([])];
  assert.deepEqual(effortsFor(claude[0], claude), ["low", "high"]);
  assert.deepEqual(effortsFor(undefined, claude), ["low", "medium", "high", "max"]);
  assert.deepEqual(effortsFor(undefined, []), EFFORT_LEVELS);
});
