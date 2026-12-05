// 作った子チャットのカードが、親の流れのいま見えている範囲にあるか（作ったときの知らせ ChildCreatedNotice が使う。純粋）

/** 上下の端（画面の座標） */
export interface Span {
  top: number;
  bottom: number;
}

/** カードの場所: shown = 見えている / above・below = 見えている範囲の上・下 / away = 描いている範囲の外（どちらか分からない） */
export type CardWhere = "shown" | "above" | "below" | "away";

/** 少しでも見えていれば「見えている」に数える高さ（px。端に 1 行だけ覗いているものは数えない） */
const PEEK = 24;

/** カードの場所を決める（card が null = 流れの仮想スクロールの外で、まだ描いていない） */
export function cardWhere(card: Span | null, view: Span): CardWhere {
  if (!card) return "away";
  if (card.bottom < view.top + PEEK) return "above";
  if (card.top > view.bottom - PEEK) return "below";
  return "shown";
}

/** 知らせの頭の矢印（どちらか分からなければ出さない） */
export const WHERE_ARROWS: Record<Exclude<CardWhere, "shown">, string> = { above: "↑ ", below: "↓ ", away: "" };
