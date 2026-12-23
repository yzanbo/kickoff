/** ポップオーバーを開いている間、「次にやること」の枠を止める操作（start = 開いた・end = やめて閉じた・finish = 頼んで閉じた。移した状態が届いてから放す） */
export interface FrameHold {
  start: () => void;
  end: () => void;
  finish: () => void;
}
