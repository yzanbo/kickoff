// ACP のモデルの一覧とコマンドの覚え（純粋な形の直しと、確かめの回数）
import { test } from "vitest";
import assert from "node:assert/strict";
import { AcpCatalog, commandOptionsOf, modelOptionsOf, type CatalogProbe } from "./catalog";
import type { SessionConfigOption } from "./protocol";

/** agy 1.5.24 の session/new の答えの設定の選択肢（確かめの記録の形） */
const AGY_OPTIONS: SessionConfigOption[] = [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: "gemini-4-hydrogen", options: [{ value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" }, { group: "more", name: "More", options: [{ value: "gemini-4-flash", name: "Gemini 4 Flash", description: "速い" }] }] },
  { id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: "high", options: ["low", "medium", "high", "xhigh"].map((v) => ({ value: v, name: v })) },
  { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: "default", options: [{ value: "default", name: "Default" }, { value: "plan", name: "Plan" }] },
];

test("モデルの一覧: model の値ごとに、考える深さ（low〜xhigh）・既定の深さ・既定のモデルを付ける（モードの項目は使わない）", () => {
  assert.deepEqual(modelOptionsOf(AGY_OPTIONS), [
    { value: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", description: "", efforts: ["low", "medium", "high", "xhigh"], default_effort: "high", supports_auto_mode: true, supports_fast_mode: false, is_default: true },
    { value: "gemini-4-flash", label: "Gemini 4 Flash", description: "速い", efforts: ["low", "medium", "high", "xhigh"], default_effort: "high", supports_auto_mode: true, supports_fast_mode: false },
  ]);
  assert.deepEqual(modelOptionsOf([AGY_OPTIONS[1]]), [], "model の項目がなければ一覧はない");
  const noThought = modelOptionsOf([AGY_OPTIONS[0]]);
  assert.deepEqual(noThought[0].efforts, []);
  assert.equal(noThought[0].default_effort, undefined);
});

test("コマンドの候補: 名前の順に、説明と引数のヒント（input.hint）を付ける。名前のないものは外す", () => {
  assert.deepEqual(
    commandOptionsOf([
      { name: "schedule", description: "Run on a schedule", input: { hint: "<when> <instruction>" } },
      { name: "compact", description: "Compact the conversation now" },
      { name: "", description: "x" },
    ]),
    [
      { name: "compact", description: "Compact the conversation now", argument_hint: "" },
      { name: "schedule", description: "Run on a schedule", argument_hint: "<when> <instruction>" },
    ],
  );
});

test("覚え: 届いたものがあれば確かめない。何も届いていなければ 1 回だけ確かめ（同時の頼みは相乗り）、失敗したらしばらく確かめ直さない", async () => {
  let probes = 0;
  let answer: () => Promise<CatalogProbe> = async () => ({ configOptions: AGY_OPTIONS, commands: [{ name: "goal" }] });
  let now = 0;
  const catalog = new AcpCatalog(() => {
    probes++;
    return answer();
  }, () => now);
  const [models, commands] = await Promise.all([catalog.models(), catalog.commands("/w")]);
  assert.equal(probes, 1);
  assert.equal(models.length, 2);
  assert.deepEqual(commands.map((c) => c.name), ["goal"]);
  // 作業フォルダで届いたコマンドは、そのフォルダで使い、ほかのフォルダでは最後に届いたものを使う
  catalog.noteCommands("/w", [{ name: "compact" }, { name: "goal" }]);
  assert.deepEqual((await catalog.commands("/w")).map((c) => c.name), ["compact", "goal"]);
  assert.deepEqual(catalog.commandNames("/other"), ["compact", "goal"]);
  assert.equal(probes, 1);

  const failing = new AcpCatalog(() => {
    probes++;
    return answer();
  }, () => now);
  answer = () => Promise.reject(new Error("ログインしていません"));
  probes = 0;
  assert.deepEqual(await failing.models(), []);
  assert.deepEqual(await failing.models(), []);
  assert.equal(probes, 1, "失敗したあとはすぐには確かめ直さない");
  now += 5 * 60_000;
  answer = async () => ({ configOptions: AGY_OPTIONS, commands: null });
  assert.equal((await failing.models()).length, 2);
  assert.equal(probes, 2);
  // 会話を開いたばかりの答えで覚え直す（空の答えでは消さない）
  failing.noteConfig([]);
  assert.equal((await failing.models()).length, 2);
});
