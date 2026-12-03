import "./RenderFrameView.css";
import type { RefObject } from "react";
import { cx } from "@/foundation/ui/lib/cx";

/**
 * 閉じた枠（useRenderFrame の ref と onLoad を付ける iframe。src は @shared/foundation/renderFrame.ts の枠のページ）を欄いっぱいに置く。
 * sandbox は allow-scripts だけ（画面と別の出どころ）。描き終わるまでは枠を隠して（部品の読み込みの途中の崩れを見せない）loadingText を重ねる。
 * className は外側の包みに足す呼ぶ側のクラス（大きさ）、messageClassName は準備中の文の見た目。title は枠の名前（読み上げ）
 */
export function RenderFrameView({
  frameRef,
  onLoad,
  loading,
  src,
  title,
  loadingText,
  className,
  messageClassName,
}: {
  frameRef: RefObject<HTMLIFrameElement | null>;
  onLoad: () => void;
  loading: boolean;
  src: string;
  title: string;
  loadingText: string;
  className?: string;
  messageClassName?: string;
}) {
  return (
    <div className={cx("render-frame", className)}>
      <iframe ref={frameRef} className={cx("render-frame-iframe", loading && "is-loading")} src={src} sandbox="allow-scripts" referrerPolicy="no-referrer" title={title} onLoad={onLoad} />
      {loading && <p className={cx("muted small render-frame-loading", messageClassName)}>{loadingText}</p>}
    </div>
  );
}
