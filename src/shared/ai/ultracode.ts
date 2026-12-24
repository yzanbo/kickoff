// ultracode（Claude が向いた作業を自分からワークフローに分ける設定）を、その AI・モデルで使えるかの決まり（コア・画面で共通）
import type { ProviderId } from "@shared/settings/types";
import { findModel } from "./models";
import { providerCan } from "./providers";
import type { ModelOption } from "./types";

/** 使えるか（unknown = モデルの一覧がまだ届いていない・一覧にないモデル） */
export type UltracodeSupport = "supported" | "unsupported" | "unknown";

/**
 * そのモデルで ultracode を使えるか。モデルの一覧は ultracode の対応を知らせないので、推論の深さに xhigh を持つかで見る
 * （Claude Code が ultracode を効かせるモデルと一致する）。モデルを決めていなければ、一覧の既定のモデルで見る
 */
export function ultracodeSupportOf(provider: ProviderId, models: readonly ModelOption[], model: string | null): UltracodeSupport {
  if (!providerCan(provider, "ultracode")) return "unsupported";
  const option = model === null ? models.find((m) => m.is_default) : findModel(models, model);
  if (!option) return "unknown";
  return option.efforts.includes("xhigh") ? "supported" : "unsupported";
}

/**
 * 実際に効かせるか。ファストモード（effectiveFastMode）と違い、使えるか分からない間も効かせる
 * （使えないモデルに渡しても Claude Code は黙って外すだけで、効かなかったことは作業の中で知らせる）
 */
export const effectiveUltracode = (support: UltracodeSupport, picked: boolean): boolean => picked && support !== "unsupported";
