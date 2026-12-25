// ⌘K の選んでいる行の決め方（純粋）: 打った言葉・ピルを変えたら先頭へ。あとから行が届いて並びが変わったら、同じ行を選び続ける

/** 行の鍵をつなぐ印（鍵に入らない文字。並びが変わったかを 1 つの文字列で比べる） */
const KEY_SEPARATOR = "\u0000";

/** 行の鍵の並びを 1 つの文字列にする（描くたびに比べる値） */
export const orderOf = (keys: readonly string[]): string => keys.join(KEY_SEPARATOR);

/** 描いたときの選び方の覚え */
export interface SelectionState {
  query: string;
  /** ON のピルをつないだもの */
  targetKey: string;
  /** 行の鍵の並び（orderOf） */
  order: string;
  /** 選んでいる行の鍵（行がなければ undefined） */
  selected: string | undefined;
  /** 探す対象の行と節が、いまの打った言葉で届き直したか（打った言葉を変えた 1 回目の描画は、まだ前の言葉の行で並べている） */
  caughtUp: boolean;
}

/** 覚えと同じ選び方か（描いている間に、違うときだけ選び直す。いつも覚え直すと、描き直しが止まらない） */
export const sameSelection = (a: SelectionState, b: SelectionState): boolean =>
  a.query === b.query && a.targetKey === b.targetKey && a.order === b.order && a.selected === b.selected && a.caughtUp === b.caughtUp;

/**
 * 描くときに選ぶ行の位置（null は動かさない）と、次に覚える選び方。
 * - 打った言葉・ピルを変えたら先頭
 * - 前の言葉の行で並べた描画のあと、行が届き直して並びが変わったら、もう一度先頭（描く前に届き直すので、前の言葉の並びで選んだ行は見えていない。
 *   覚えたままにすると、上に入った行（名前がぴったりの操作など）より下を選んでしまう）
 * - それ以外で並びが変わったら（GitHub の検索・読み込みの終わった節）、見えていた同じ行を選び続け、その行がなくなったら位置のまま
 * - 並びが変わらなければ（↑↓・ポインタで選び直した）動かさない
 */
export function nextSelection(prev: SelectionState, now: SelectionState): { index: number | null; held: SelectionState } {
  const keys = now.order === "" ? [] : now.order.split(KEY_SEPARATOR);
  const changed = prev.order !== now.order;
  if (prev.query !== now.query || prev.targetKey !== now.targetKey || (!prev.caughtUp && changed)) return { index: 0, held: { ...now, selected: keys.at(0) } };
  const at = changed && prev.selected !== undefined ? keys.indexOf(prev.selected) : -1;
  if (at >= 0) return { index: at, held: { ...now, selected: prev.selected } };
  return { index: null, held: now };
}
