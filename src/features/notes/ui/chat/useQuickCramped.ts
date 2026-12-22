import { useLayoutEffect, useState, type RefObject } from "react";
import { observeSize } from "@/foundation/ui/hooks/useSizeObserver";
import { isQuickCramped } from "./quickFitModel";

/**
 * 欄が低く、ノートの下の入力欄を出すと本文が読めないか（右の欄を上下に分けた・ウィンドウが低いなど）。入力欄は縮まないので、そのままでは本文の高さが 0 になり、
 * スクロールもできない。覚えている見え方（quickChatHidden）は変えないので、欄が高くなれば入力欄が戻る。
 * 入力欄にピントがある間は畳まない（書いて入力欄が伸びたときに、書いている途中で消さない）。
 * body は本文の入れ物、slot は入力欄を畳む入れ物、quick は入力欄の中身（畳んでいる間も描いたままなので高さを測れる。まだ描いていなければ null）
 */
export function useQuickCramped(body: RefObject<HTMLElement | null>, slot: RefObject<HTMLElement | null>, quick: HTMLElement | null): boolean {
  const [cramped, setCramped] = useState(false);
  useLayoutEffect(() => {
    const bodyEl = body.current;
    const slotEl = slot.current;
    if (!bodyEl || !slotEl || !quick) return;
    const check = () => {
      // 裏のタブ（display: none）では測れないので、前の答えのままにする
      if (bodyEl.offsetWidth === 0) return;
      const next = isQuickCramped({ body: bodyEl.offsetHeight, slot: slotEl.offsetHeight, quick: quick.offsetHeight });
      if (next && slotEl.contains(document.activeElement)) return;
      setCramped(next);
    };
    check();
    const stops = [observeSize(bodyEl, check), observeSize(quick, check)];
    return () => stops.forEach((stop) => stop());
  }, [body, slot, quick]);
  return cramped;
}
