import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { makeChat } from "@shared/chat/testing";
import { effectiveFastMode, fastSupportOf } from "@shared/ai/models";
import {
  fitTaskChatAiValues,
  resolveTaskChatAiValues,
  sameTaskChatAiValues,
  showsTaskChatAiNote,
  taskChatAiBaseOf,
  taskChatAiChangesOf,
  taskChatAiSummaryOf,
  taskChatAiTargetKey,
  toTaskChatOptionsPatch,
} from "./taskChatAiModel";

const m = (value: string, patch: Partial<ModelOption> = {}): ModelOption => ({
  value,
  label: value,
  description: "",
  efforts: ["low", "medium", "high"],
  supports_auto_mode: true,
  supports_fast_mode: false,
  ...patch,
});

test("taskChatAiBaseOf & resolveTaskChatAiValues: 新規既定・既存現在値・別チャット切替・外部更新への追従と編集保持", () => {
  const defaults = { model: "sonnet", effort: "medium" as const, fast_mode: false };
  const chat1 = makeChat(1, { provider: "claude", model: "opus", effort: "high", fast_mode: true });
  const chat2 = makeChat(2, { provider: "claude", model: "haiku", effort: "low", fast_mode: false });
  const models = [
    m("opus", { supports_fast_mode: true }),
    m("sonnet", { supports_fast_mode: false }),
    m("haiku", { efforts: ["low"], supports_fast_mode: false }),
  ];

  // 1. 新規チャットの既定
  const baseNew = taskChatAiBaseOf(null, defaults);
  assert.deepEqual(resolveTaskChatAiValues({ key: taskChatAiTargetKey(null, "claude"), base: baseNew, edit: null, models, provider: "claude" }), {
    model: "sonnet",
    effort: "medium",
    fast_mode: false,
  });

  // 2. 編集中でも、key と base が変わらなければ編集中の値を保つ
  const edited = { key: "chat:1", base: taskChatAiBaseOf(chat1, defaults), value: { model: "sonnet", effort: "low" as const, fast_mode: false } };
  assert.deepEqual(
    resolveTaskChatAiValues({ key: "chat:1", base: taskChatAiBaseOf(chat1, defaults), edit: edited, models, provider: "claude" }),
    { model: "sonnet", effort: "low", fast_mode: false },
  );

  // 3. 同一 AI の別チャット（chat2）へ切り替えると、新しいチャットの現在値へ追従する
  assert.deepEqual(
    resolveTaskChatAiValues({ key: "chat:2", base: taskChatAiBaseOf(chat2, defaults), edit: edited, models, provider: "claude" }),
    { model: "haiku", effort: "low", fast_mode: false },
  );

  // 4. 同じチャットでも外部から設定が更新（base が変化）されたら新しい現在値へ追従する
  const updatedChat1 = makeChat(1, { provider: "claude", model: "opus", effort: "low", fast_mode: false });
  assert.deepEqual(
    resolveTaskChatAiValues({ key: "chat:1", base: taskChatAiBaseOf(updatedChat1, defaults), edit: edited, models, provider: "claude" }),
    { model: "opus", effort: "low", fast_mode: false },
  );
  assert.equal(sameTaskChatAiValues(baseNew, defaults), true);
});

test("toTaskChatOptionsPatch & fastSupportOf: 5 AI のファストモード条件と permission_mode 除外を徹底する", () => {
  const claudeOpus = m("opus", { supports_fast_mode: true });
  const claudeSonnet = m("sonnet", { supports_fast_mode: false });
  const geminiModel = m("gemini-2.5", { supports_fast_mode: true });

  // Claude / Codex の対応モデルのみ fast_mode をそのまま渡す
  const supported = toTaskChatOptionsPatch({ model: "opus", effort: "high", fast_mode: true }, fastSupportOf(claudeOpus, false, "claude"), "claude");
  assert.deepEqual(supported, { model: "opus", effort: "high", fast_mode: true });
  assert.equal("permission_mode" in supported, false);

  // Claude 非対応モデルは fast_mode: false
  assert.deepEqual(
    toTaskChatOptionsPatch({ model: "sonnet", effort: "medium", fast_mode: true }, fastSupportOf(claudeSonnet, false, "claude"), "claude"),
    { model: "sonnet", effort: "medium", fast_mode: false },
  );

  // モデル取得中・未通知（Sonnet・Haiku など）のときも、欄に見せたとおり fast_mode: false を送る（省くと既存チャットの前の値のまま送られる）
  assert.deepEqual(
    toTaskChatOptionsPatch({ model: "custom", effort: "high", fast_mode: true }, fastSupportOf(undefined, true, "codex"), "codex"),
    { model: "custom", effort: "high", fast_mode: false },
  );
  const unknownSonnet = m("sonnet", { supports_fast_mode: null });
  assert.equal(fastSupportOf(unknownSonnet, false, "claude"), "unknown");
  assert.deepEqual(
    toTaskChatOptionsPatch({ model: "sonnet", effort: "low", fast_mode: true }, fastSupportOf(unknownSonnet, false, "claude"), "claude"),
    { model: "sonnet", effort: "low", fast_mode: false },
  );

  // Gemini / Copilot / Cursor は常に fast_mode: false、Cursor は model も省略する
  assert.deepEqual(
    toTaskChatOptionsPatch({ model: "gemini-2.5", effort: "medium", fast_mode: true }, fastSupportOf(geminiModel, false, "gemini"), "gemini"),
    { model: "gemini-2.5", effort: "medium", fast_mode: false },
  );
  assert.deepEqual(
    toTaskChatOptionsPatch({ model: null, effort: "low", fast_mode: true }, fastSupportOf(undefined, false, "cursor"), "cursor"),
    { effort: "low", fast_mode: false },
  );
});

test("taskChatAiChangesOf: Codex でモデルが null のチャットは、何も変えずに比べても「変えた」にならない（比べる元はモデルに合わせた値）", () => {
  const models = [m("gpt-6.1-sol", { label: "GPT-6.1-Sol", is_default: true }), m("gpt-6.1-luna", { label: "GPT-6.1-Luna" })];
  const base = taskChatAiBaseOf(makeChat(1, { provider: "codex", model: null, effort: null, fast_mode: false }), null);
  const fittedBase = fitTaskChatAiValues(base, models, "codex");
  // 一覧の外の名前を受け付けない AI は、null を一覧の既定のモデルに直す
  assert.equal(fittedBase.model, "gpt-6.1-sol");
  const values = resolveTaskChatAiValues({ key: "chat:1", base, edit: null, models, provider: "codex" });
  const changes = taskChatAiChangesOf(values, fittedBase);
  assert.deepEqual(changes, { model: false, effort: false, fast_mode: false });
  // 合わせる前の値と比べると、直った分が「変えた」になってしまう
  assert.equal(taskChatAiChangesOf(values, base).model, true);
  assert.equal(showsTaskChatAiNote({ isNew: false, open: false, changes }), false);
  assert.deepEqual(taskChatAiSummaryOf({ provider: "codex", values, fastMode: false, models, loadingModels: false, changes }), [
    { text: "Codex", changed: false },
    { text: "Sol 6.1", changed: false },
    { text: "指定しない（モデルの既定）", changed: false },
  ]);
});

test("taskChatAiChangesOf & showsTaskChatAiNote: 変えた項目に色を付け、既存のチャットでは開いている間か変えた間だけ添え書きを出す。新しいチャットは比べない", () => {
  const models = [m("opus", { label: "Opus 5.5", efforts: ["low", "max"], supports_fast_mode: true }), m("sonnet", { label: "Sonnet 5.0" })];
  const fittedBase = fitTaskChatAiValues({ model: "opus", effort: "max", fast_mode: true }, models, "claude");
  const edited = { model: "opus", effort: "low" as const, fast_mode: false };
  const changes = taskChatAiChangesOf(edited, fittedBase);
  assert.deepEqual(changes, { model: false, effort: true, fast_mode: true });
  assert.deepEqual(taskChatAiSummaryOf({ provider: "claude", values: edited, fastMode: false, models, loadingModels: false, changes }), [
    { text: "Claude Code", changed: false },
    { text: "Opus 5.5", changed: false },
    { text: "Low", changed: true },
    { text: "ファストモードを使わない", changed: true },
  ]);
  assert.equal(showsTaskChatAiNote({ isNew: false, open: false, changes }), true);
  // 同じ値に戻せば、色も添え書きも消える（開いている間は添え書きだけ出す）
  const same = taskChatAiChangesOf(fittedBase, fittedBase);
  assert.equal(showsTaskChatAiNote({ isNew: false, open: false, changes: same }), false);
  assert.equal(showsTaskChatAiNote({ isNew: false, open: true, changes: same }), true);
  assert.deepEqual(taskChatAiSummaryOf({ provider: "claude", values: fittedBase, fastMode: true, models, loadingModels: false, changes: same }), [
    { text: "Claude Code", changed: false },
    { text: "Opus 5.5", changed: false },
    { text: "Max", changed: false },
    { text: "ファストモード", changed: false },
  ]);
  // 新しいチャットは書き換わるチャットがないので比べず、開いていても添え書きを出さない
  const none = taskChatAiChangesOf(edited, null);
  assert.deepEqual(none, { model: false, effort: false, fast_mode: false });
  assert.equal(showsTaskChatAiNote({ isNew: true, open: true, changes: none }), false);
});

test("taskChatAiSummaryOf: モデルの言葉は開いた欄の選択肢と同じ（読み込み中・AI の既定・ほかの AI の既定・届く前の指定・モデルを選べない AI）", () => {
  const none = { model: false, effort: false, fast_mode: false };
  const modelText = (provider: Parameters<typeof taskChatAiSummaryOf>[0]["provider"], model: string | null, models: ModelOption[], loadingModels: boolean) =>
    taskChatAiSummaryOf({ provider, values: { model, effort: null, fast_mode: false }, fastMode: false, models, loadingModels, changes: none })[1].text;
  const codexModels = [m("gpt-6.1-sol", { label: "GPT-6.1-Sol", is_default: true })];

  assert.equal(modelText("claude", null, [], true), "読み込み中…");
  assert.equal(modelText("claude", null, [m("opus", { label: "Opus 5.5" })], false), "AI の既定");
  assert.equal(modelText("codex", null, [], true), "読み込み中…");
  assert.equal(modelText("codex", null, [], false), "Codex の既定");
  assert.equal(modelText("codex", null, codexModels, false), "Codex の既定（Sol 6.1）");
  // 指定していて一覧がまだなら、生の ID ではなく「読み込み中…」
  assert.equal(modelText("claude", "opus", [], true), "読み込み中…");
  assert.equal(modelText("claude", "opus", [m("opus", { label: "Opus 5.5" })], false), "Opus 5.5");
  assert.equal(modelText("cursor", null, [], false), "モデル: AI の既定に任せる");
});

test("taskChatAiSummaryOf: ファストモードは対応を確かめた値で出す（一覧を読んでいる間は、チャットの値がオンでも出さず、変えた項目にもしない。送る値のオフと食い違わないように）", () => {
  const chat = makeChat(1, { provider: "claude", model: "opus", effort: "max", fast_mode: true });
  const base = taskChatAiBaseOf(chat, null);
  const key = taskChatAiTargetKey(chat.id, "claude");
  // useTaskChatAiOptions と同じ順で、表示する値・対応・変えた項目・まとめを求める
  const summaryOf = (models: ModelOption[], loadingModels: boolean) => {
    const values = resolveTaskChatAiValues({ key, base, edit: null, models, provider: "claude" });
    const fastSupport = fastSupportOf(models.find((x) => x.value === values.model), loadingModels, "claude");
    const changes = taskChatAiChangesOf(values, fitTaskChatAiValues(base, models, "claude"));
    const fastMode = effectiveFastMode(fastSupport, values.fast_mode);
    return { values, fastSupport, changes, summary: taskChatAiSummaryOf({ provider: "claude", values, fastMode, models, loadingModels, changes }) };
  };

  // 一覧を読んでいる間: モデルが一覧にないので、合わせてもチャットのファストモード（オン）は残るが、対応はまだ分からない
  const loading = summaryOf([], true);
  assert.equal(loading.values.fast_mode, true);
  assert.equal(loading.fastSupport, "loading");
  assert.deepEqual(loading.changes, { model: false, effort: false, fast_mode: false });
  assert.deepEqual(loading.summary, [
    { text: "Claude Code", changed: false },
    { text: "読み込み中…", changed: false },
    { text: "Max", changed: false },
  ]);
  // 送る値もオフ（まとめに出さないことと食い違わない）
  assert.equal(toTaskChatOptionsPatch(loading.values, loading.fastSupport, "claude").fast_mode, false);

  // 一覧が届いて、そのモデルが対応していると分かれば出す
  const loaded = summaryOf([m("opus", { label: "Opus 5.5", efforts: ["low", "max"], supports_fast_mode: true })], false);
  assert.equal(loaded.fastSupport, "supported");
  assert.deepEqual(loaded.summary.at(-1), { text: "ファストモード", changed: false });
});
