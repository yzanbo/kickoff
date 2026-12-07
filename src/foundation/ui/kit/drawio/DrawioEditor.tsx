import "./DrawioEditor.css";
import { drawioEditorUrl, isDrawioXml } from "@shared/foundation/drawioEditor";
import { RenderFrameView } from "@/foundation/ui/kit/RenderFrameView";
import { useAppliedTheme } from "@/foundation/ui/theme/useAppliedTheme";
import { useDrawioEditor, type DrawioEditorOptions } from "./useDrawioEditor";

/**
 * draw.io の図（.drawio・.dio）を欄いっぱいに開く（開いたノート・ファイルのタブの「図で表示」「プレビュー」）。ふだんは帯のない見るだけの図
 * （ページの切り替え・拡大縮小だけ）で、editing のときだけ draw.io の編集画面（直すと onChange で文書は未保存、枠の中の ⌘S で onSave）。
 * どちらも同梱の draw.io を閉じた枠（コアの DRAWIO_EDITOR_BASE。sandbox は allow-scripts だけ・外へ通信できない CSP）で動かす。
 * 見るだけと編集画面・画面のテーマを替えたら枠を作り直し、いまの中身（書きかけも）を読み込み直す。ほかで変わって文書が読み直したとき（revision）は
 * 作り直さずに中身を差し替える（useDrawioEditor）。
 * 開けない中身（根が mxfile でない XML など）は開かず、元の文字の見方を案内する（開くと空の図になり、保存で元の中身を消すため）
 */
export default function DrawioEditor(props: Omit<DrawioEditorOptions, "dark">) {
  const theme = useAppliedTheme();
  if (!isDrawioXml(props.source())) {
    return <p className="muted small drawio-message">draw.io の図として開けません（中身が draw.io の XML ではありません）。元の XML は表示の切り替えで見られます。</p>;
  }
  return <DrawioFrame key={`${theme}:${props.editing}`} {...props} dark={theme === "dark"} />;
}

/** 読み込めるまでは枠を隠して「図の準備中…」 */
function DrawioFrame(props: DrawioEditorOptions) {
  const { frameRef, loading } = useDrawioEditor(props);
  return (
    <RenderFrameView
      frameRef={frameRef}
      onLoad={() => {}}
      loading={loading}
      src={drawioEditorUrl(props.dark, props.editing)}
      title={props.title}
      loadingText="図の準備中…"
      className="drawio-editor"
      messageClassName="drawio-message"
    />
  );
}
