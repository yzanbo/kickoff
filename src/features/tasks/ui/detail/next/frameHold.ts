/** ポップオーバーを開いている間、「次にやること」の枠を止める操作（start = 開いた・end = やめて閉じた・finish = 頼んで閉じた。移した状態が届いてから放す） */
export interface FrameHold {
  start: () => void;
  end: () => void;
  finish: () => void;
}

/**
 * マウスで押している途中なら、離して click が届いてから fn を呼ぶ（ほかは、すぐ呼ぶ）。ポップオーバーは外側を押し下げたときに閉じるので、
 * そこで枠を放すと、枠が縮むか入れ替わって、押そうとしたボタンに click が届かない
 */
export function afterPress(fn: () => void): void {
  if (document.querySelector(":active") === null) return fn();
  window.addEventListener("mouseup", () => setTimeout(fn), { once: true, capture: true });
}
