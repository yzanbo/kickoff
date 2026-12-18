// 1 回だけ聞く頼み（ask）に使う AI・モデル・推論の深さの選び方（ブランチ名の提案・入力欄の要約が同じ決まりを使う。パソコンとスマホで同じ）
import type { EffortLevel, ProviderId } from "@shared/settings/types";
import { providerCan } from "./providers";
import type { ModelOption, ProviderStatus } from "./types";

/** 選んだモデル・推論の深さと、選んだときの AI（null は AI の既定に任せる） */
export interface AskPick {
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
}

/** 1 回だけ聞ける AI の一覧（状態の capabilities に ask を含むもの。コアも同じ hasCapability で決める） */
export function askableProvidersOf(statuses: readonly ProviderStatus[] | undefined): ProviderId[] {
  return statuses?.filter((s) => s.capabilities.includes("ask")).map((s) => s.id) ?? [];
}

/**
 * いまの AI で残す選択（AI が替わっていれば null = 消えたものとして扱い、AI の既定に任せる）。
 * 選ぶ AI は、自分で選んでいない間は頼む欄の AI に合わせて替わるので、前の AI で選んだモデルの名前をほかの AI に送らない
 */
export function keptCustomPick(pick: AskPick | null, provider: ProviderId | null): AskPick | null {
  return pick !== null && pick.provider === provider ? pick : null;
}

/** モデルを切り替えたとき、選択中の推論の深さがそのモデルに対応していなければ既定（null）へ戻す */
export function sanitizeCustomEffort(effort: EffortLevel | null, modelValue: string | null, models: readonly ModelOption[]): EffortLevel | null {
  const current = modelValue ? models.find((m) => m.value === modelValue) : undefined;
  if (current && effort !== null && !current.efforts.includes(effort)) return null;
  return effort;
}

/**
 * 選んだものから聞き方を作る（モデルを選べない AI では、どちらも null = AI の既定に任せる）。
 * 本文のキーはルートごとに違う（ブランチ名は model、要約は model_id）ので、詰め替えは使う側がする
 */
export function askPickOptions(provider: ProviderId, pick: Pick<AskPick, "model" | "effort"> | null): { modelId: string | null; effort: EffortLevel | null } {
  if (!providerCan(provider, "models")) return { modelId: null, effort: null };
  return { modelId: pick?.model ?? null, effort: pick?.effort ?? null };
}
