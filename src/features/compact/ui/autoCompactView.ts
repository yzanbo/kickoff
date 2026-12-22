// メーターに出す自動圧縮の位置の材料と見せ方（線の % と文）。位置そのものの計算は @shared/ai/autoCompact の autoCompactPoint
import type { AutoCompactFacts, AutoCompactPoint } from "@shared/ai/autoCompact";
import type { Chat } from "@shared/chat/types";
import { PROVIDER_LABELS, type ChatOptions, type ProviderId } from "@shared/settings/types";
import { formatTokens } from "@/foundation/ui/lib/format";

/**
 * 位置を決める材料。chat は既存のチャット（送る前は null）、picked は入力欄の選択。
 * 上限は次のやり取りから効くので、モデルは次に送るもの（picked）で見る。まだ送っていない別のモデルなら、チャットに覚えた上限と実測は前のモデルのものなので使わない
 */
export function autoCompactBasis(chat: Chat | null, picked: ChatOptions | undefined): Pick<AutoCompactFacts, "tokens" | "model" | "window" | "measured"> {
  if (!chat) return { tokens: picked?.auto_compact_tokens ?? null, model: picked?.model ?? null, window: null, measured: null };
  const tokens = chat.auto_compact_tokens;
  if (picked && picked.model !== chat.model) return { tokens, model: picked.model, window: null, measured: null };
  const { context_auto_compact_window: window, context_auto_compact_threshold: threshold, context_auto_compact_enabled: enabled } = chat;
  return { tokens, model: chat.model, window: chat.context_window, measured: window === null ? null : { window, threshold, enabled: enabled ?? true } };
}

export interface AutoCompactView {
  /** 円の外の矢印と棒の縦線の位置（コンテキストの上限に対する %。上限か位置が分からなければ null） */
  markPct: number | null;
  /** 円の読み上げに足す文（線があるときだけ） */
  markText: string | null;
  /** 選択欄の下に出す文（出すものがなければ null） */
  line: string | null;
}

/** 選択欄の下の文（注記があれば注記、なければ始まる位置） */
function lineOf({ at, source, note }: AutoCompactPoint, provider: ProviderId, tokens: number | null): string | null {
  const start = at === null ? null : `約 ${formatTokens(at)} で圧縮`;
  switch (note) {
    case "disabled":
      return `${PROVIDER_LABELS[provider]} の設定で、自動圧縮が無効になっています`;
    case "overridden":
      return `${PROVIDER_LABELS[provider]} の別の設定が優先されるため、${start}します`;
    case "capped":
      return `設定 ${formatTokens(tokens ?? 0)} はモデルの上限に収まらないため、${start}します`;
    case "pending":
      return "次のやり取りで反映";
    case "needs_model":
      return "モデルを選ぶと設定が効きます";
    case "unknown_limit":
      return "モデルの上限が分からないため既定で動作します";
    case null:
      return start && (source === "estimate" ? `${start}（目安）` : start);
  }
}

export function autoCompactView(point: AutoCompactPoint, { provider, tokens, window }: { provider: ProviderId; tokens: number | null; window: number | null }): AutoCompactView {
  const markPct = point.at !== null && window ? Math.min(100, (point.at / window) * 100) : null;
  const markText = markPct === null ? null : `${Math.round(markPct)}%（${formatTokens(point.at!)} トークン）で自動圧縮${point.source === "estimate" ? "（目安）" : ""}`;
  return { markPct, markText, line: lineOf(point, provider, tokens) };
}
