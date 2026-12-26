import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useSizeObserver } from "@/foundation/ui/hooks/useSizeObserver";

/** 左右の端の先に、まだ隠れている中身があるか（その側を薄くぼかす） */
export interface ScrollEdges {
  start: boolean;
  end: boolean;
}

/** 縦のホイールを横に動かす */
function scrollSideways(e: WheelEvent) {
  const el = e.currentTarget as HTMLElement;
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
  e.preventDefault();
  el.scrollLeft += e.deltaY;
}

/**
 * 横にスクロールする列（定型文の列）。縦のホイールも横に動かし（マウスでも送れるように。横にあふれていないときと、
 * 横のスクロールの操作（トラックパッドの横スワイプ）はそのまま）、左右にまだ中身があるかを返す。
 * deps が変わったら（中身が変わった）測り直す
 */
export function useHorizontalScroller(deps: unknown) {
  const current = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState<ScrollEdges>({ start: false, end: false });
  const measure = useCallback(() => {
    const el = current.current;
    if (!el) return;
    const start = el.scrollLeft > 1;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, []);
  const sizeRef = useSizeObserver<HTMLDivElement>(measure);
  // 列はあとから出る・隠れることがあるので、要素が付いたとき・外れたときに見張りを始める・やめる。React の onWheel は passive で止められないので、自分で受ける
  const ref = (el: HTMLDivElement | null) => {
    current.current = el;
    if (!el) return;
    const stop = sizeRef(el);
    el.addEventListener("wheel", scrollSideways, { passive: false });
    return () => {
      current.current = null;
      stop?.();
      el.removeEventListener("wheel", scrollSideways);
    };
  };
  // 中身が変わったら（deps）測り直す
  useLayoutEffect(measure, [deps, measure]);
  return { ref, edges, onScroll: measure };
}
