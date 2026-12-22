// 自動圧縮の上限（チャットの選択 auto_compact_tokens。トークン数。null = その AI・モデルの既定）の決まり。コアと画面で共通
import type { ProviderId } from "@shared/settings/types";
import { providerCan } from "./providers";

/** 選べるいちばん小さい量（Claude Code の設定 autoCompactWindow の下限に合わせる。ほかの AI も同じ） */
export const AUTO_COMPACT_TOKENS_MIN = 100_000;
/** 受け付けるいちばん大きい量（打ち間違いを止めるだけの上限。モデルの上限を超えた分は、渡すときに収める） */
export const AUTO_COMPACT_TOKENS_MAX = 10_000_000;

/** その AI で使える値に直す（上限を渡せない AI では、保存した値が残っていても既定） */
export function fitAutoCompactTokens(provider: ProviderId, tokens: number | null): number | null {
  return providerCan(provider, "auto_compact_window") ? tokens : null;
}

/** Copilot で圧縮を始めさせる、いちばん遅い割合（0.95 で会話を止めて圧縮を待つので、その手前） */
const COPILOT_RATIO_MAX = 0.94;

/** Copilot に渡す、圧縮を始める割合（limit = モデルの一覧の上限） */
export function copilotCompactRatio(tokens: number, limit: number): number {
  return Math.min(tokens / limit, COPILOT_RATIO_MAX);
}
