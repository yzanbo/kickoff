import { OFFICE_FRAME_PATH, type OfficeFrameKind } from "@shared/notes/officeFrame";
import { RenderFrameView } from "@/foundation/ui/kit/RenderFrameView";
import { officeHandOffMessage } from "./noteOfficeModel";
import { NoteQuickLookGuide } from "./NoteQuickLookGuide";
import { useOfficeFrame } from "./useOfficeFrame";

/**
 * Word・PowerPoint のファイル（見るだけ）。部品が文書の中身を innerHTML で書くので、この画面の文書では描かず、
 * 閉じた枠（コアの /office-frame。sandbox は allow-scripts だけ = 画面と別の出どころ・外へ通信できない CSP）の中で描く（useOfficeFrame）。
 * 描き終わるまでは枠を隠して「表示の準備中…」。大きすぎる・描けなかったときは、クイックルック・既定のアプリへの案内に替える。
 * file はファイルの絶対パス（案内のボタンに渡す）。版が変わったら呼ぶ側が key で作り直す
 */
export default function NoteOfficeView({ kind, url, name, file }: { kind: OfficeFrameKind; url: string; name: string; file: string }) {
  const { frameRef, state, onLoad } = useOfficeFrame(kind, url);
  if (state.status === "failed" || state.status === "tooLarge") return <NoteQuickLookGuide file={file} name={name} message={officeHandOffMessage(kind, state)} />;
  return (
    <RenderFrameView
      frameRef={frameRef}
      onLoad={onLoad}
      loading={state.status === "loading"}
      src={OFFICE_FRAME_PATH}
      title={name}
      loadingText="表示の準備中…"
      messageClassName="note-message"
    />
  );
}
