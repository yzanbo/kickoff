import { useEffect, useRef, useState } from "react";
import { observeSize } from "@/foundation/ui/hooks/useSizeObserver";

/** 1 行に縮めた枠の高さ（px。NextAction.css の data-compact と同じ） */
const COMPACT_HEIGHT = 40;

/**
 * 枠を 1 行に縮めるか。枠（frame）は流れる中身の先頭に置き、下へ流すと、縮めた高さの分だけを残して上に隠れたところで縮める。
 * extra = 縮める前と縮めたあとの高さの差（px）。縮める前は枠をこの分だけ上に隠し、縮めたあとは枠の下をこの分だけ空ける。
 * 中身の全体の高さと、見えている中身の位置が変わらないので、縮んだせいでスクロールが戻ってまた広がる、を繰り返さない。
 * 縮めるかは、中身の先頭に置いた高さ extra の目印（mark）が見えているかで決める
 */
export function useCompact() {
  const frame = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(COMPACT_HEIGHT);
  const [passed, setPassed] = useState(false);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    // 縮めている間は測らない（縮める前の高さを覚えておくため）
    return observeSize(el, ({ height }) => {
      if (el.dataset.compact === undefined) setFull(Math.ceil(height));
    });
  }, []);

  const extra = Math.max(0, full - COMPACT_HEIGHT);
  // 目印の高さが変わったら見張り直す（下へ流した所で枠が出ると、初めは高さがなく、あとから付いても「見えていない」のままで知らせが来ないため）
  useEffect(() => {
    const el = mark.current;
    if (!el || extra === 0) return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries.at(-1);
      // 隠れたタブの中では大きさがなくなり、いつも「見えていない」になる。前の答えのままにする
      if (entry === undefined || frame.current?.getClientRects().length === 0) return;
      setPassed(!entry.isIntersecting && entry.boundingClientRect.height > 0);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [extra]);

  return { frame, mark, passed, extra };
}
