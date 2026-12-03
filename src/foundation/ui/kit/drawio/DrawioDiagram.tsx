import "./DrawioDiagram.css";
import { useState } from "react";
import { DRAWIO_FRAME_PATH } from "@shared/foundation/drawioFrame";
import { cx } from "@/foundation/ui/lib/cx";
import { useAppliedTheme } from "@/foundation/ui/theme/useAppliedTheme";
import { useDrawioFrame } from "./useDrawioFrame";

/**
 * draw.io の図（.drawio・.dio の中身 xml。見るだけ）を欄いっぱいに描く（開いたノート・ファイルのタブのプレビュー）。
 * 部品が中で innerHTML を多く使い、既定で外のサイトへ読みに行くので、この画面の文書では描かず、閉じた枠（コアの /drawio-frame。
 * sandbox は allow-scripts だけ = 画面と別の出どころ・外へ通信できない CSP）の中で描く。画面のテーマに合わせて暗い色でも描く。
 * 1 つの枠で描くのは 1 回だけなので、中身・テーマが変わったら枠を作り直す。title は枠の名前（読み上げ）
 */
export default function DrawioDiagram({ xml, title }: { xml: string; title: string }) {
  const theme = useAppliedTheme();
  // 中身が変わった回（中身そのものを key にしない。大きな図の文字を比べ続けないため）
  const [shown, setShown] = useState({ xml, revision: 0 });
  if (shown.xml !== xml) setShown({ xml, revision: shown.revision + 1 });
  return <DrawioFrame key={`${theme}:${shown.revision}`} xml={xml} dark={theme === "dark"} title={title} />;
}

/** 描き終わるまでは枠を隠して「図の準備中…」。描けなかったら理由と、元の文字の見方 */
function DrawioFrame({ xml, dark, title }: { xml: string; dark: boolean; title: string }) {
  const { frameRef, state, onLoad } = useDrawioFrame(xml, dark);
  if (state.status === "failed") {
    return <p className="muted small drawio-message">draw.io の図を表示できませんでした（{state.message}）。元の XML は表示の切り替えで見られます。</p>;
  }
  const loading = state.status === "loading";
  return (
    <div className="drawio-diagram">
      <iframe ref={frameRef} className={cx("drawio-frame", loading && "is-loading")} src={DRAWIO_FRAME_PATH} sandbox="allow-scripts" referrerPolicy="no-referrer" title={title} onLoad={onLoad} />
      {loading && <p className="muted small drawio-message drawio-loading">図の準備中…</p>}
    </div>
  );
}
