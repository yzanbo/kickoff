// ピントを移す先が描かれるのを待つ仕組み（要素を読まない。何を探すかは頼む側の tryFocus が決める）

/** 待つ上限（ms）。フレームの数で数えないのは、画面の速さで長さが変わらず、隠れたウィンドウでフレームが止まっても、戻ったときに急に移らないため */
const LIMIT_MS = 3000;

export interface FocusWaitDeps {
  /** 次のフレームの予約（取り消す関数を返す） */
  frame(fn: () => void): () => void;
  /** いまの時刻（ms） */
  now(): number;
  /** 利用者が押した・キーを打ったら呼ぶ（外す関数を返す） */
  onUserInput(fn: () => void): () => void;
}

/**
 * 移せる（tryFocus が true を返す）まで 1 フレームごとに試す。上限を過ぎた・利用者がほかの操作をしたらやめる（遅れて届いたピントが、利用者の操作を奪わない）。
 * 待つのはいつも 1 つだけ（次を頼むと前はやめる）
 */
export function createFocusWait(deps: FocusWaitDeps): (tryFocus: () => boolean) => void {
  let stop: (() => void) | null = null;
  return (tryFocus) => {
    stop?.();
    const until = deps.now() + LIMIT_MS;
    const offInput = deps.onUserInput(() => end());
    const step = () => {
      if (deps.now() > until || tryFocus()) end();
      else cancelFrame = deps.frame(step);
    };
    let cancelFrame = deps.frame(step);
    const end = () => {
      cancelFrame();
      offInput();
      if (stop === end) stop = null;
    };
    stop = end;
  };
}
