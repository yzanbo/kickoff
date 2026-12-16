// ブランチ名提案の純粋な計算: 1 プッシュ実効設定の表示文字列・初期値分解・AI 回答反映後の接頭辞と末尾の整列
import type { ModelOption, ProviderAskDefault, ProviderStatus } from "@shared/ai/types";
import { EFFORT_LABELS, PROVIDER_LABELS, type EffortLevel, type ProviderId } from "@shared/settings/types";
import { unusedBranch, type TaskBranchPrefixChoice } from "@shared/tasks/branches";
import type { TaskBranchNameResult } from "@shared/tasks/types";
import { modelDisplayName } from "@/features/ai/ui";
import { taskBranchName } from "./taskStartModel";

/** 1 回問い合わせ（ask）に対応する AI の一覧 */
export function askableProvidersOf(statuses: readonly ProviderStatus[] | undefined): ProviderId[] {
  return statuses?.filter((s) => s.capabilities.includes("ask")).map((s) => s.id) ?? [];
}

/** 1 プッシュ提案時に使う実効設定の表示文（例:「Claude Code · Haiku · Low」「Codex · 読み込み中…」「Gemini · AI の既定に任せる」。推論の深さはチャット欄と同じ EFFORT_LABELS） */
export function askDefaultLabelOf(
  provider: ProviderId,
  state: { data?: ProviderAskDefault; loading: boolean; error?: string },
  models: ModelOption[],
): string {
  const name = PROVIDER_LABELS[provider];
  if (state.loading && state.data === undefined) return `${name} · 読み込み中…`;
  if (state.error !== undefined || state.data === undefined) return `${name} · AI の既定に任せる`;
  const { model, model_label, effort } = state.data;
  if (model === null && model_label === null && effort === null) return `${name} · AI の既定に任せる`;
  const modelText = model_label ?? (model ? modelDisplayName(models, model) : null) ?? "AI の既定に任せる";
  const effortText = effort ? EFFORT_LABELS[effort] : null;
  return effortText ? `${name} · ${modelText} · ${effortText}` : `${name} · ${modelText}`;
}

/** ブランチ名欄の初期値を接頭辞と後ろの名前に分解する（接頭辞固定設定と既存ワークツリー重複回避を反映） */
export function initialBranchParts(
  taskNumber: number,
  usedBranches: readonly (string | null)[],
  defaultPrefix: TaskBranchPrefixChoice,
): { prefix: TaskBranchPrefixChoice; suffix: string; branch: string } {
  const branch = taskBranchName(taskNumber, usedBranches, defaultPrefix);
  if (defaultPrefix !== null && branch.startsWith(defaultPrefix)) {
    return { prefix: defaultPrefix, suffix: branch.slice(defaultPrefix.length), branch };
  }
  return { prefix: defaultPrefix, suffix: branch, branch };
}

export interface BranchSuggestSnapshot {
  reqId: number;
  mut: number;
  prefix: TaskBranchPrefixChoice;
  suffix: string;
  settingsKey: string;
}

/** 提案待ちの間に別の提案要求・手入力・固定設定変更が起きていないか判定する */
export function shouldApplyBranchSuggestion(snap: BranchSuggestSnapshot, current: BranchSuggestSnapshot): boolean {
  return (
    current.reqId === snap.reqId &&
    current.mut === snap.mut &&
    current.prefix === snap.prefix &&
    current.suffix === snap.suffix &&
    current.settingsKey === snap.settingsKey
  );
}

/** AI 提案結果に対して既存ワークツリー重複回避を行い、左端の接頭辞選択と右欄文字列をそろえる */
export function applySuggestedBranch(
  result: Pick<TaskBranchNameResult, "branch" | "prefix">,
  usedBranches: readonly (string | null)[],
): { prefix: TaskBranchPrefixChoice; suffix: string; branch: string } {
  const branch = unusedBranch(result.branch, usedBranches);
  if (result.prefix !== null && branch.startsWith(result.prefix)) {
    return { prefix: result.prefix, suffix: branch.slice(result.prefix.length), branch };
  }
  return { prefix: result.prefix, suffix: branch, branch };
}

/** ［∨］で選んだモデル・推論の深さと、選んだときの［∨］の AI */
export interface CustomModelPick {
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
}

/**
 * いまの［∨］の AI で残す選択（AI が替わっていれば null = 消えたものとして扱い、AI の既定に任せる）。
 * ［∨］の AI は、自分で選んでいない間は作業するチャットの AI に合わせて替わるので、前の AI で選んだモデルの名前をほかの AI に送らない
 */
export function keptCustomPick(pick: CustomModelPick | null, provider: ProviderId | null): CustomModelPick | null {
  return pick !== null && pick.provider === provider ? pick : null;
}

/** ［∨］でモデルを切り替えたとき、選択中の推論の深さがそのモデルに対応していなければ既定（null）へ戻す */
export function sanitizeCustomEffort(
  effort: EffortLevel | null,
  modelValue: string | null,
  models: readonly ModelOption[],
): EffortLevel | null {
  const current = modelValue ? models.find((m) => m.value === modelValue) : undefined;
  if (current && effort !== null && !current.efforts.includes(effort)) return null;
  return effort;
}
