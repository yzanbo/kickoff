// タスク詳細の全入口で使う「頼むチャットの AI」（新しいチャットなら「新しいチャットの AI」）の設定の計算
// （新規・既存切替、外部設定追従、ファストモード条件統一、送信用パッチ変換、閉じた欄のまとめと変えた項目）
import { providerCan } from "@shared/ai/providers";
import type { ModelOption } from "@shared/ai/types";
import type { Chat } from "@shared/chat/types";
import { CHAT_ONLY_INITIAL, EFFORT_LABELS, PROVIDER_LABELS, WORKFLOW_SIZE_LABELS, type ChatOnlyOptions, type ChatOptions, type EffortLevel, type ProviderId } from "@shared/settings/types";
import type { TaskChatOptionsPatch } from "@shared/tasks/types";
import { effectiveFastMode, modelDisplayName, type FastSupport } from "@shared/ai/models";
import { EFFORT_UNSET_LABEL, fitChatOptions, providerDefaultModelLabel } from "@/features/ai/ui";

/** タスク詳細の設定欄で扱う項目（権限モードは含めない） */
export interface TaskChatAiValues extends ChatOnlyOptions {
  model: string | null;
  effort: EffortLevel | null;
  fast_mode: boolean;
}

/** 送信先または基底値が同じ間だけ有効な編集状態（base が null なら、取りやめた予約から戻した値。基底値が届く前に入るので、送信先だけを見る） */
export interface TaskChatAiEdit {
  key: string;
  base: TaskChatAiValues | null;
  value: TaskChatAiValues;
}

const EMPTY_AI_VALUES: TaskChatAiValues = { model: null, effort: null, fast_mode: false, ...CHAT_ONLY_INITIAL };

const pickValues = ({ model, effort, fast_mode, ultracode, workflow_size }: TaskChatAiValues): TaskChatAiValues => ({ model, effort, fast_mode, ultracode, workflow_size });

/** 2 つの設定値が同じか */
export function sameTaskChatAiValues(a: TaskChatAiValues, b: TaskChatAiValues): boolean {
  return a.model === b.model && a.effort === b.effort && a.fast_mode === b.fast_mode && a.ultracode === b.ultracode && a.workflow_size === b.workflow_size;
}

/** 選択対象（既存チャット ID または新しいチャットの AI）を表す識別キー */
export function taskChatAiTargetKey(chatId: number | null, provider: ProviderId): string {
  return chatId !== null ? `chat:${chatId}` : `new:${provider}`;
}

/** 選択中の相手に応じた基準値（既存チャットはその現在値、新規チャットはアプリ＋プロジェクト既定） */
export function taskChatAiBaseOf(
  chat: Pick<Chat, keyof TaskChatAiValues> | null,
  defaults: Pick<ChatOptions, keyof TaskChatAiValues> | null,
): TaskChatAiValues {
  const src = chat ?? defaults;
  return src ? pickValues(src) : EMPTY_AI_VALUES;
}

/** 取りやめた予約から戻した値（送信先と、そのとき送った設定から） */
export const returnedTaskChatAiEdit = (key: string, options: TaskChatOptionsPatch): TaskChatAiEdit => ({ key, base: null, value: { ...EMPTY_AI_VALUES, ...options } });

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
    input.edit !== null && input.edit.key === input.key && (input.edit.base === null || sameTaskChatAiValues(input.edit.base, input.base))
      ? input.edit.value
      : input.base;
  return fitTaskChatAiValues(raw, input.models, input.provider);
}

/** 設定値をモデルに合わせる（一覧にないモデル・そのモデルが対応していない深さとファストモードを外す。ultracode は、対応していないモデルでも残す。チャット欄と同じ fitChatOptions の決まり） */
export function fitTaskChatAiValues(value: TaskChatAiValues, models: readonly ModelOption[], provider: ProviderId): TaskChatAiValues {
  return pickValues(fitChatOptions({ ...value, permission_mode: "default", auto_compact_tokens: null }, models, provider));
}

/** 既存のチャットのいまの値から変えた項目（色と添え書きを出す） */
export interface TaskChatAiChanges {
  model: boolean;
  effort: boolean;
  fast_mode: boolean;
  ultracode: boolean;
  workflow_size: boolean;
}

const NO_TASK_CHAT_AI_CHANGES: TaskChatAiChanges = { model: false, effort: false, fast_mode: false, ultracode: false, workflow_size: false };

/**
 * 変えた項目。比べる元は、チャットのいまの値をモデルに合わせた値（fittedBase）。合わせる前の値と比べると、モデルが null の
 * Codex などのチャットは、何も変えなくても既定のモデルに直った分が「変えた」になるため。
 * fittedBase が null（新しいチャット）なら、書き換わる既存のチャットがないので比べない
 */
export function taskChatAiChangesOf(values: TaskChatAiValues, fittedBase: TaskChatAiValues | null): TaskChatAiChanges {
  if (fittedBase === null) return NO_TASK_CHAT_AI_CHANGES;
  return {
    model: values.model !== fittedBase.model,
    effort: values.effort !== fittedBase.effort,
    fast_mode: values.fast_mode !== fittedBase.fast_mode,
    ultracode: values.ultracode !== fittedBase.ultracode,
    workflow_size: values.workflow_size !== fittedBase.workflow_size,
  };
}

/** 変えた項目が 1 つでもあるか */
const hasTaskChatAiChanges = (changes: TaskChatAiChanges): boolean => Object.values(changes).some(Boolean);

/**
 * 「送るとこのチャットの設定も変わります」を添えるか。既存のチャットで、欄を開いている間と、閉じていてもいまの値から変えた項目がある間
 * （変えた値を残したまま閉じても、知らずにチャットの設定を変えないように）
 */
export function showsTaskChatAiNote(input: { isNew: boolean; open: boolean; changes: TaskChatAiChanges }): boolean {
  return !input.isNew && (input.open || hasTaskChatAiChanges(input.changes));
}

/** 閉じた AI の欄のまとめの 1 項目（changed = いまの値から変えた項目。色を付ける） */
export interface TaskChatAiSummaryPart {
  text: string;
  changed: boolean;
}

/**
 * モデルを指定しない（null）ときの言葉。開いた欄のモデルの 1 番目の選択肢と、閉じたまとめで同じにする
 * （Claude は「AI の既定」、ほかの AI はその AI の既定のモデル。一覧を読んでいる間は「読み込み中…」）
 */
export function unsetModelLabelOf(provider: ProviderId, models: ModelOption[], loadingModels: boolean): string {
  if (provider === "claude") return loadingModels ? "読み込み中…" : "AI の既定";
  return loadingModels && models.length === 0 ? "読み込み中…" : providerDefaultModelLabel(provider, models);
}

/** 閉じた欄のモデルの言葉（開いた欄のモデルの選択肢と同じ。modelDisplayName は一覧が空だと生の ID を返すので、届くまでは「読み込み中…」） */
function modelTextOf(provider: ProviderId, model: string | null, models: ModelOption[], loadingModels: boolean): string {
  if (!providerCan(provider, "models")) return "モデル: AI の既定に任せる";
  if (model === null) return unsetModelLabelOf(provider, models, loadingModels);
  return loadingModels && models.length === 0 ? "読み込み中…" : modelDisplayName(models, model);
}

/**
 * 閉じた AI の欄のまとめ（AI · モデル · 推論の深さ［· ファストモード］［· ultracode］）。言葉は開いた欄の選択肢と同じにする。
 * fastMode は対応を確かめた値（effectiveFastMode）で、確かめている間に送る値（オフ）と食い違わないようにする。
 * ultracodeOn も効かせる値（effectiveUltracode）で、規模を選んでいれば添える。
 * ファストモード・ultracode を外したときは、変えたことが見えるよう「〜を使わない」を添える
 */
export function taskChatAiSummaryOf(input: {
  provider: ProviderId;
  values: TaskChatAiValues;
  fastMode: boolean;
  ultracodeOn: boolean;
  models: ModelOption[];
  loadingModels: boolean;
  changes: TaskChatAiChanges;
}): TaskChatAiSummaryPart[] {
  const { provider, values, changes } = input;
  const parts: TaskChatAiSummaryPart[] = [
    { text: PROVIDER_LABELS[provider], changed: false },
    { text: modelTextOf(provider, values.model, input.models, input.loadingModels), changed: changes.model },
    { text: values.effort ? EFFORT_LABELS[values.effort] : EFFORT_UNSET_LABEL, changed: changes.effort },
  ];
  if (input.fastMode) parts.push({ text: "ファストモード", changed: changes.fast_mode });
  else if (changes.fast_mode && !values.fast_mode) parts.push({ text: "ファストモードを使わない", changed: true });
  if (input.ultracodeOn) {
    const size = values.workflow_size === null ? "" : `（規模: ${WORKFLOW_SIZE_LABELS[values.workflow_size]}）`;
    parts.push({ text: `ultracode${size}`, changed: changes.ultracode || changes.workflow_size });
  } else if (changes.ultracode && !values.ultracode) parts.push({ text: "ultracode を使わない", changed: true });
  return parts;
}

/**
 * API へ渡す変更パッチを作る（permission_mode は含めない）。ファストモードは欄に見せた値をいつも入れる
 * （対応が取得中・分からないときも省かずにオフ。チャット欄が送る値と同じ）。ultracode は、効かないモデルでも選んだ値のまま送る（対応するモデルに戻したら効くように）
 */
export function toTaskChatOptionsPatch(value: TaskChatAiValues, fastSupport: FastSupport, provider: ProviderId): TaskChatOptionsPatch {
  return {
    ...(providerCan(provider, "models") ? { model: value.model } : {}),
    effort: value.effort,
    fast_mode: providerCan(provider, "fast_mode") && effectiveFastMode(fastSupport, value.fast_mode),
    ultracode: value.ultracode,
    workflow_size: value.workflow_size,
  };
}
