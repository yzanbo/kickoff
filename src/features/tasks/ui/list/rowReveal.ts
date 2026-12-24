// 一覧の行を見えるところまで動かす（目立たせる行 useHighlightScroll と、作った・名前を変えた候補の行 useCandidateReveal で同じもの）
import { scrollTopToReveal } from "./scrollModel";

/** 行が描かれるのを待つ上限（ms。一覧・チャット・別ウィンドウの URL が後から届くとき）。過ぎたら動かさない */
export const ROW_WAIT_MS = 3000;
/** 1 フレームで待った時間に数える上限（ms。裏のウィンドウで描くのが止まっていた間を、待った時間に数えない） */
export const FRAME_CAP_MS = 50;

/** 祖先のまとまり（Collapse）が開き終えたか（.open が付き、開く動きが動いていない。動きを減らす設定では動きがない） */
export function collapsesSettled(row: Element, body: Element): boolean {
  for (let el = row.parentElement; el && el !== body; el = el.parentElement) {
    if (el.classList.contains("collapse") && (!el.classList.contains("open") || el.getAnimations().length > 0)) return false;
  }
  return true;
}

/** 行が隠れていれば、見えるところまで body の scrollTop だけを動かす（scrollIntoView は外側の overflow: hidden の箱まで動かすおそれがある） */
export function revealRow(body: HTMLElement, row: Element): void {
  const box = body.getBoundingClientRect();
  const top = box.top + body.clientTop;
  const next = scrollTopToReveal({ top, bottom: top + body.clientHeight, scrollTop: body.scrollTop }, row.getBoundingClientRect());
  if (next !== null) body.scrollTop = next;
}
