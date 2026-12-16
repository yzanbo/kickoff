// タスク詳細の全入口で使う「作業するチャットの AI」設定の計算（新規・既存切替、外部設定追従、ファストモード条件統一、送信用パッチ変換）
import { providerCan } from "@shared/ai/providers";
import type { ModelOption } from "@shared/ai/types";
import type { Chat } from "@shared/chat/types";
import type { ChatOptions, EffortLevel, ProviderId } from "@shared/settings/types";
import type { TaskChatOptionsPatch } from "@shared/tasks/types";
import { fitChatOptions, type FastSupport } from "@/features/ai/ui";

/** タスク詳細の設定欄で扱う 3 項目（権限モードは含めない） */
export interface TaskChatAiValues {
  model: string | null;
  effort: EffortLevel | null;
  fast_mode: boolean;
}

/** 送信先または基底値が同じ間だけ有効な編集状態 */
export interface TaskChatAiEdit {
  key: string;
  base: TaskChatAiValues;
  value: TaskChatAiValues;
}

const EMPTY_AI_VALUES: TaskChatAiValues = { model: null, effort: null, fast_mode: false };

/** 2 つの設定値が同じか */
export function sameTaskChatAiValues(a: TaskChatAiValues, b: TaskChatAiValues): boolean {
  return a.model === b.model && a.effort === b.effort && a.fast_mode === b.fast_mode;
}

/** 選択対象（既存チャット ID または新しいチャットの AI）を表す識別キー */
export function taskChatAiTargetKey(chatId: number | null, provider: ProviderId): string {
  return chatId !== null ? `chat:${chatId}` : `new:${provider}`;
}

/** 選択中の相手に応じた基準値（既存チャットはその現在値、新規チャットはアプリ＋プロジェクト既定） */
export function taskChatAiBaseOf(
  chat: Pick<Chat, "model" | "effort" | "fast_mode"> | null,
  defaults: Pick<ChatOptions, "model" | "effort" | "fast_mode"> | null,
): TaskChatAiValues {
  const src = chat ?? defaults;
  return src ? { model: src.model, effort: src.effort, fast_mode: src.fast_mode } : EMPTY_AI_VALUES;
}

/**
 * 表示する設定値を求める。
 * 同じ対象かつ基準値（チャット現在値・プロジェクト既定）が変わっていなければ編集中の値を保ち、
 * 別チャットへの切替・AI 切替・外部からの設定変化時は新しい基準値へ追従したうえでモデル適合させる
 */
export function resolveTaskChatAiValues(input: {
  key: string;
  base: TaskChatAiValues;
  edit: TaskChatAiEdit | null;
  models: readonly ModelOption[];
  provider: ProviderId;
}): TaskChatAiValues {
  const raw =
    input.edit !== null && input.edit.key === input.key && sameTaskChatAiValues(input.edit.base, input.base)
      ? input.edit.value
      : input.base;
  const fitted = fitChatOptions({ ...raw, permission_mode: "default" }, input.models, input.provider);
  return { model: fitted.model, effort: fitted.effort, fast_mode: fitted.fast_mode };
}

/** API へ渡す変更パッチを作る（permission_mode は含めない） */
export function toTaskChatOptionsPatch(
  value: TaskChatAiValues,
  fastSupport: FastSupport,
  provider: ProviderId,
): TaskChatOptionsPatch {
  const patch: TaskChatOptionsPatch = {
    ...(providerCan(provider, "models") ? { model: value.model } : {}),
    effort: value.effort,
  };
  if (!providerCan(provider, "fast_mode") || fastSupport === "unsupported") {
    patch.fast_mode = false;
  } else if (fastSupport === "supported") {
    patch.fast_mode = value.fast_mode;
  }
  return patch;
}
