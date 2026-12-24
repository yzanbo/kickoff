// 流れの一番下を見ているかの決め方（純粋関数。useMarkSeen が既読にする前に使う）

/** 流れの枠の大きさとスクロールの位置（HTMLElement がそのまま入る） */
export type TimelineBox = Pick<HTMLElement, "clientWidth" | "clientHeight" | "scrollHeight" | "scrollTop">;

/**
 * 流れが画面に出ているか。最大化したツールパネル・ターミナル・チャットの右の欄に覆われると、表のタブのまま幅か高さが 0 になる
 * （高さ 0 だと一番下にいる計算になることがあるので、位置だけでは見分けられない）
 */
export const laidOut = (box: TimelineBox): boolean => box.clientWidth > 0 && box.clientHeight > 0;

/**
 * 一番下を見ているか: 流れが画面に出ていて、下端から slackPx より近く、Kickoff の画面にフォーカスがあるか、このチャットを自分で操作した（acted）。
 * 操作したときにフォーカスを求めないのは、埋め込みブラウザの webview やほかのアプリにフォーカスを置いたままでもチャットの上でスクロールはでき、
 * そのとき document.hasFocus() は false になるため
 */
export function seesBottom(box: TimelineBox, { focused, acted, slackPx }: { focused: boolean; acted: boolean; slackPx: number }): boolean {
  if (!(focused || acted) || !laidOut(box)) return false;
  return box.scrollHeight - box.scrollTop - box.clientHeight < slackPx;
}
