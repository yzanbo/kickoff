import { useEffect, useRef, type RefObject } from "react";

/**
 * 名前をその場で変え終えたら（renaming が false に戻ったら）、名前を変えた行・カードにピントを戻す（続けて ↑↓ などのキーで動けるように）。返す ref を、その行・カードに付ける。
 * 変えている間は要素を入力欄の入れ物に替える行・カードで使う: 入力欄（InlineName）が覚えた開く前の要素はもうなく、欄の戻し先にならない。
 * 戻すのは次の描画の前で、ピントがどこにもないときだけ: ほかを押して欄を閉じたときは、押した所へピントが移る途中に欄が消えるので、すぐに戻すと押した所のピントを奪う
 */
export function useRenameFocus<E extends HTMLElement>(renaming: boolean): RefObject<E | null> {
  const item = useRef<E>(null);
  const wasRenaming = useRef(false);
  useEffect(() => {
    if (renaming) {
      wasRenaming.current = true;
      return;
    }
    if (!wasRenaming.current) return;
    wasRenaming.current = false;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === null || document.activeElement === document.body) item.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [renaming]);
  return item;
}
