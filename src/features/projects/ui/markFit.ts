import { useLayoutEffect, useRef } from "react";
import { observeSize } from "@/foundation/ui/hooks/useSizeObserver";

/**
 * 名前が「…」で切れるときだけ、名前のすぐ前の印（ProjectMark）を隠す（印の分の幅を名前に回す）。ref は名前の要素（省略できる = overflow: hidden と
 * text-overflow: ellipsis を持つ）に渡す。測るときはいったん印を出して名前が収まるかを見て、収まらなければ隠す（大きさの知らせはレイアウトのあと・描く前に届くので、
 * 出し入れは画面に出ない）。名前の要素が中身の幅で止まるチップでも、外の幅が広がれば戻せるよう、並びの親の大きさも見る。
 * 印は React の state でなく要素の display で出し入れする（描き直さずに、同じ知らせの中で測り直せるように。印の style の --hue とは別の項目）
 */
export function useMarkFit<T extends HTMLElement>(text: string) {
  const nameRef = useRef<T>(null);
  useLayoutEffect(() => {
    const name = nameRef.current;
    const row = name?.parentElement;
    if (!name || !row) return;
    const check = () => {
      const mark = name.previousElementSibling;
      if (!(mark instanceof HTMLElement) || !mark.classList.contains("project-mark")) return;
      mark.style.removeProperty("display");
      // 隠れている間（display: none のタブなど。幅 0）は測らない（収まらないと見て隠したままにしないため）
      if (name.clientWidth === 0 && name.scrollWidth === 0) return;
      if (name.scrollWidth > name.clientWidth) mark.style.display = "none";
    };
    check();
    const stops = [observeSize(name, check), row.parentElement ? observeSize(row.parentElement, check) : undefined];
    return () => {
      for (const stop of stops) stop?.();
    };
  }, [text]);
  return nameRef;
}
