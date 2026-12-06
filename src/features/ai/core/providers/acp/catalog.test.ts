// ACP のモデルの一覧とコマンドの覚え（純粋な形の直しと、確かめの回数）
import { test } from "vitest";
import assert from "node:assert/strict";
import { AcpCatalog, commandOptionsOf, modelOptionsOf, probeModelThoughts, type CatalogProbe, type ModelThought } from "./catalog";
import type { SessionConfigOption } from "./protocol";
import { AGY_THOUGHT_LEVEL } from "@/features/ai/core/providers/testing/acp";

/** agy 1.5.24 の session/new の答えの設定の選択肢（確かめの記録の形） */
const AGY_OPTIONS: SessionConfigOption[] = [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: "gemini-4-hydrogen", options: [{ value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" }, { group: "more", name: "More", options: [{ value: "gemini-4-flash", name: "Gemini 4 Flash", description: "速い" }] }] },
  AGY_THOUGHT_LEVEL,
  { id: "mode", name: "Mode", category: "mode", type: "select", currentValue: "default", options: [{ value: "default", name: "Default" }, { value: "plan", name: "Plan" }] },
];

const thoughtOption = (levels: string[], currentValue: string): SessionConfigOption => ({
  id: "thought_level",
  name: "Thinking Level",
  category: "thought_level",
  type: "select",
  currentValue,
  options: levels.map((v) => ({ value: v, name: v })),
});

test("モデルの一覧: model の値ごとに、考える深さ・既定の深さ・既定のモデルを付ける（モデルごとの深さがあればそれを優先）", () => {
  assert.deepEqual(modelOptionsOf(AGY_OPTIONS), [
    { value: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", description: "", efforts: ["low", "medium", "high", "xhigh"], default_effort: "high", supports_auto_mode: true, supports_fast_mode: false, is_default: true },
    { value: "gemini-4-flash", label: "Gemini 4 Flash", description: "速い", efforts: ["low", "medium", "high", "xhigh"], default_effort: "high", supports_auto_mode: true, supports_fast_mode: false },
  ]);
  const perModel = new Map<string, ModelThought>([
    ["gemini-4-hydrogen", { efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "high" }],
    ["gemini-4-flash", { efforts: [], defaultEffort: null }],
  ]);
  assert.deepEqual(modelOptionsOf(AGY_OPTIONS, perModel), [
    { value: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", description: "", efforts: ["low", "medium", "high", "xhigh"], default_effort: "high", supports_auto_mode: true, supports_fast_mode: false, is_default: true },
    { value: "gemini-4-flash", label: "Gemini 4 Flash", description: "速い", efforts: [], supports_auto_mode: true, supports_fast_mode: false },
  ]);
  assert.deepEqual(modelOptionsOf([AGY_OPTIONS[1]]), [], "model の項目がなければ一覧はない");
  const noThought = modelOptionsOf([AGY_OPTIONS[0]]);
  assert.deepEqual(noThought[0].efforts, []);
  assert.equal(noThought[0].default_effort, undefined);
});

test("probeModelThoughts: 既定以外のモデルを切り替えてモデルごとの考える深さを集め、空応答や失敗は無視して続ける", async () => {
  const modelOpt: SessionConfigOption = {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "gemini-4-hydrogen",
    options: [
      { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
      { value: "gemini-4-carbon", name: "Gemini 4 Carbon" },
      { value: "gemini-pro-orchestrator", name: "Orchestrator (Carbon)" },
      { value: "broken-model", name: "Broken" },
      { value: "stub-model", name: "Stub" },
    ],
  };
  const initial: SessionConfigOption[] = [modelOpt, AGY_THOUGHT_LEVEL];
  const asked: string[] = [];
  const rpc = {
    request: async <T = unknown>(_method: string, params?: unknown): Promise<T> => {
      const value = (params as { value: string }).value;
      asked.push(value);
      if (value === "gemini-4-carbon") return { configOptions: [{ ...modelOpt, currentValue: value }, thoughtOption(["low", "medium", "high"], "medium")] } as T;
      if (value === "gemini-pro-orchestrator") return { configOptions: [{ ...modelOpt, currentValue: value }] } as T;
      if (value === "broken-model") throw new Error("unsupported");
      return { configOptions: [] } as T;
    },
  };
  const thoughts = new Map<string, ModelThought>();
  await probeModelThoughts(rpc, "ses-1", initial, thoughts);
  assert.deepEqual(asked, ["gemini-4-carbon", "gemini-pro-orchestrator", "broken-model", "stub-model"], "既定モデルは問い合わせない");
  assert.deepEqual(thoughts.get("gemini-4-hydrogen"), { efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "high" });
  assert.deepEqual(thoughts.get("gemini-4-carbon"), { efforts: ["low", "medium", "high"], defaultEffort: "medium" });
  assert.deepEqual(thoughts.get("gemini-pro-orchestrator"), { efforts: [], defaultEffort: null });
  assert.equal(thoughts.has("broken-model"), false);
  assert.equal(thoughts.has("stub-model"), false, "空配列の応答では既定のフォールバックを壊さない");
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

test("覚え: 届いたものがあれば確かめない。未確認のモデルがあれば 1 回だけ確かめ（同時の頼みは相乗り）、失敗したらしばらく確かめ直さない", async () => {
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

  // 先に noteConfig で 2 モデルの一覧だけ届いた状態では、未確認のモデルを補うため 1 回だけ確かめる
  let partialProbes = 0;
  const partial = new AcpCatalog(async () => {
    partialProbes++;
    return {
      configOptions: AGY_OPTIONS,
      thoughtsByModel: new Map<string, ModelThought>([
        ["gemini-4-hydrogen", { efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "high" }],
        ["gemini-4-flash", { efforts: ["low", "medium", "high"], defaultEffort: "medium" }],
      ]),
      commands: null,
    };
  });
  partial.noteConfig(AGY_OPTIONS);
  const resolved = await partial.models();
  assert.equal(partialProbes, 1);
  assert.deepEqual(resolved.map((m) => [m.value, m.efforts, m.default_effort]), [
    ["gemini-4-hydrogen", ["low", "medium", "high", "xhigh"], "high"],
    ["gemini-4-flash", ["low", "medium", "high"], "medium"],
  ]);
  // 実行中の手動変更通知で既存の default_effort は上書きしない
  partial.noteConfigUpdate([{ ...AGY_OPTIONS[0], currentValue: "gemini-4-flash" }, thoughtOption(["low", "medium", "high"], "low")]);
  assert.equal((await partial.models())[1].default_effort, "medium");
  assert.equal(partialProbes, 1, "一度確かめたら再起動しない");

  // モデルが 1 つだけなら noteConfig の時点で揃うので確かめない
  let singleProbes = 0;
  const single = new AcpCatalog(async () => {
    singleProbes++;
    return { configOptions: [], commands: null };
  });
  single.noteConfig([{ id: "model", name: "Model", category: "model", type: "select", currentValue: "gemini-4-hydrogen", options: [{ value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" }] }, AGY_THOUGHT_LEVEL]);
  assert.equal((await single.models()).length, 1);
  assert.equal(singleProbes, 0);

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
