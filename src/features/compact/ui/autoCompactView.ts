// メーターに出す自動圧縮の位置の見せ方（線の % と文）。位置そのものの計算は @shared/ai/autoCompact の autoCompactPoint
import type { AutoCompactPoint } from "@shared/ai/autoCompact";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { autoCompactTokensText } from "@/features/ai/ui";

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
  const start = at === null ? null : `約 ${autoCompactTokensText(at)} で圧縮`;
  switch (note) {
    case "disabled":
      return `${PROVIDER_LABELS[provider]} の設定で、自動圧縮が無効になっています`;
    case "overridden":
      return `${PROVIDER_LABELS[provider]} の別の設定が優先されるため、${start}します`;
    case "capped":
      return `設定 ${autoCompactTokensText(tokens ?? 0)} はモデルの上限に収まらないため、${start}します`;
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
  const markText = markPct === null ? null : `${Math.round(markPct)}%（${autoCompactTokensText(point.at!)} トークン）で自動圧縮${point.source === "estimate" ? "（目安）" : ""}`;
  return { markPct, markText, line: lineOf(point, provider, tokens) };
}
