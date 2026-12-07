import "./DrawioEditor.css";
import { drawioEditorUrl, isDrawioXml } from "@shared/foundation/drawioEditor";
import { RenderFrameView } from "@/foundation/ui/kit/RenderFrameView";
import { useAppliedTheme } from "@/foundation/ui/theme/useAppliedTheme";
import { useDrawioEditor, type DrawioEditorOptions } from "./useDrawioEditor";

/**
 * draw.io の図（.drawio・.dio）を欄いっぱいの編集画面で開く（開いたノート・ファイルのタブの「図で表示」「プレビュー」）。
 * 編集画面は閉じた枠（コアの DRAWIO_EDITOR_BASE。sandbox は allow-scripts だけ・外へ通信できない CSP）の中で動き、
 * 直すと onChange（文書は未保存になる）、枠の中の ⌘S で onSave。画面のテーマに合わせて暗い見た目でも開く（替わったら枠を作り直し、いまの中身を読み込み直す）。
 * 中身を読み込むのは枠を作ったときだけなので、ほかで変わった中身を読み直したら、呼ぶ側が key を替えて作り直す。
 * 編集画面で開けない中身（根が mxfile でない XML など）は開かず、元の文字の見方を案内する（開くと空の図になり、保存で元の中身を消すため）
 */
export default function DrawioEditor(props: Omit<DrawioEditorOptions, "dark">) {
  const theme = useAppliedTheme();
  if (!isDrawioXml(props.source())) {
    return <p className="muted small drawio-message">draw.io の図として開けません（中身が draw.io の XML ではありません）。元の XML は表示の切り替えで見られます。</p>;
  }
  return <DrawioFrame key={theme} {...props} dark={theme === "dark"} />;
}

/** 読み込めるまでは枠を隠して「図の準備中…」 */
function DrawioFrame(props: DrawioEditorOptions) {
  const { frameRef, loading } = useDrawioEditor(props);
  return (
    <RenderFrameView
      frameRef={frameRef}
      onLoad={() => {}}
      loading={loading}
      src={drawioEditorUrl(props.dark)}
      title={props.title}
      loadingText="図の準備中…"
      className="drawio-editor"
      messageClassName="drawio-message"
    />
  );
}
