import type { ModelOption, ProviderAskDefault } from "@shared/ai/types";
import { effortWithin, isEffortLevel } from "@shared/ai/effort";
import type { EffortLevel } from "@shared/settings/types";
import type { AskModel } from "@/features/ai/core/providers/types";
import type { ModelInfo } from "./sdk";

/** Copilot の答え（モデルの一覧）を Kickoff の形にする（純粋関数） */

const usable = (m: ModelInfo) => m.policy?.state !== "disabled";

/** モデルのコンテキストの上限（SDK は分からないときに 0 を入れるので、0 以下は null） */
export function contextWindowOf(model: ModelInfo | undefined): number | null {
  const limit = model?.capabilities?.limits?.max_context_window_tokens ?? 0;
  return limit > 0 ? limit : null;
}

/** チャット欄のモデルの一覧（組織の決まりで切られたものは除く。ファストモードは Copilot にないので出さない） */
export function toModelOptions(models: ModelInfo[]): ModelOption[] {
  return models.filter(usable).map((m) => ({
    value: m.id,
    label: m.name || m.id,
    description: m.billing?.multiplier !== undefined ? `プレミアムリクエスト ×${m.billing.multiplier}` : "",
    efforts: (m.supportedReasoningEfforts ?? []).filter(isEffortLevel),
    supports_auto_mode: true,
    supports_fast_mode: false,
    ...(contextWindowOf(m) !== null ? { context_window: contextWindowOf(m)! } : {}),
  }));
}

/**
 * 1 回だけ聞くとき（ask）のモデル。名前を決め打ちせず、一覧の値段の倍率（billing.multiplier）で選ぶ: light = いちばん安いもの、
 * standard = 倍率 1 以下でいちばん高いもの（プレミアムリクエストを多く使わない）。一覧が取れなければ Copilot の既定（null）
 */
export function askModelOf(models: ModelInfo[], tier: AskModel): string | null {
  const priced = models.filter(usable).map((m) => ({ id: m.id, rate: m.billing?.multiplier ?? 1 }));
  if (priced.length === 0) return null;
  const byRate = [...priced].sort((a, b) => a.rate - b.rate);
  if (tier === "light") return byRate[0].id;
  return [...byRate].reverse().find((m) => m.rate <= 1)?.id ?? byRate[0].id;
}

/** Copilot のモデルと対応状況を踏まえて ask 用の推論の深さを決める（capabilities.supports.reasoningEffort === true のときのみ返す） */
export function copilotAskEffort(modelInfo: ModelInfo | undefined, requested: EffortLevel | null): EffortLevel | null {
  if (requested === null) return null;
  if (!modelInfo) return requested;
  if (modelInfo.capabilities?.supports?.reasoningEffort !== true) return null;
  const efforts = (modelInfo.supportedReasoningEfforts ?? []).filter(isEffortLevel);
  return efforts.length > 0 ? effortWithin(requested, efforts) : requested;
}

/** 1 プッシュの ask（最安モデル＋推論の深さ対応時は low）の実効設定を決める */
export function askLightDefault(models: ModelInfo[]): ProviderAskDefault {
  const candidates = models.filter(usable);
  if (candidates.length === 0) return { model: null, model_label: null, effort: null };
  const sorted = [...candidates].sort((a, b) => (a.billing?.multiplier ?? 1) - (b.billing?.multiplier ?? 1));
  const chosen = sorted[0]!;
  return {
    model: chosen.id,
    model_label: chosen.name || chosen.id,
    effort: copilotAskEffort(chosen, "low"),
  };
}
