import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { makeChat } from "@shared/chat/testing";
import { fastSupportOf } from "@/features/ai/ui";
import {
  resolveTaskChatAiValues,
  sameTaskChatAiValues,
  taskChatAiBaseOf,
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
