import { useRef, type ReactNode } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { useDraftRestrictions } from "@/features/chat/ui";
import { useIsCommonProject, useProjects } from "@/features/projects/ui";
import type { NoteChatHandle } from "./NoteChat";
import { NoteChatPane, NoteQuickSlot } from "./NoteChatPane";
import { NoteChatToggle } from "./NoteChatToggle";
import { useNoteChatLayout } from "./useNoteChatLayout";

/** 送る前の保存ができなかったときの文（送らない） */
const SAVE_FAILED = "書きかけを保存できなかったので送りませんでした（ほかで変わっていれば、上の案内で読み直すか上書きしてから送ってください）";

/**
 * 開いたファイルのノートのチャット（見出しの吹き出し・本文の右か下の欄・欄を閉じている間のノートの下の入力欄）。
 * ノート・文字のファイル・CSV（NoteView）、画像・PDF・動画・Office・読めないファイルの枠（NoteFileView）、Excel（NoteXlsxView）で同じに置く。
 * shown = 出す（読み終えた・一覧にあるファイルで、AI に見せないノート・隠しファイルでないとき。noteSharesWithAi）。出さないときは本文の入れ物だけを描く。
 * save = 送る前に書きかけを保存する（AI はファイルを読むので。保存できなければ送らない。見るだけのファイルは省く）。handle = 欄を外から動かす API（「ノートのチャットに追加」）
 */
export function useNoteChat({ shown, save }: { shown: boolean; save?: () => Promise<boolean> }) {
  const { body, pane, slot, quickRef, ...layout } = useNoteChatLayout();
  const handle = useRef<NoteChatHandle | null>(null);
  const beforeSend = async () => {
    if (save && !(await save())) throw new Error(SAVE_FAILED);
  };
  return { shown, body, pane, slot, quickRef, handle, layout, beforeSend };
}

type NoteChatState = ReturnType<typeof useNoteChat>;

/** 見出しの吹き出し（ノートのチャットの見え方の切り替え。出さないときは描かない） */
export function NoteChatHeadToggle({ chat }: { chat: NoteChatState }) {
  const { layout } = chat;
  if (!chat.shown) return null;
  return <NoteChatToggle open={layout.chatOpen} quickHidden={layout.quickHidden} quickCramped={layout.quickCramped} onOpenChange={layout.setChatOpen} onQuickHiddenChange={layout.setQuickHidden} />;
}

/**
 * 本文の入れ物（.note-body）。出すときは中身（children）の右か下にノートのチャットの欄を並べ、入れ物の下に欄を閉じている間の入力欄を置く
 * （中身は入れ物の直の子として並ぶので、横に並べるときは中身が自分で幅を取る。枠と Excel は .note-file-content で包む）。
 * sendWait = 送る指示を待たせる間の文（NoteAddonState.sendWait）
 */
export function NoteChatBody({ chat, projectId, path, sendWait = null, children }: { chat: NoteChatState; projectId: number; path: string; sendWait?: string | null; children: ReactNode }) {
  const { shown, layout, body, pane, slot, handle, quickRef, beforeSend } = chat;
  // まだチャットがないノートの制限選択を、ノートのチャット欄と下の簡易入力欄で共有する（ノートを切り替えたら同期リセット）
  const provider = useProjects().projectsById.get(projectId)?.provider ?? "claude";
  const common = useIsCommonProject(projectId);
  const draftRestrictions = useDraftRestrictions({ common, provider, resetKey: `${projectId}:${path}` });
  return (
    <>
      <div ref={body} className={cx("note-body", shown && "with-chat", shown && layout.bodyClassName)} style={shown ? layout.bodyStyle : undefined}>
        {children}
        {shown && <NoteChatPane layout={layout} paneRef={pane} projectId={projectId} path={path} beforeSend={beforeSend} handleRef={handle} sendWait={sendWait} draftRestrictions={draftRestrictions} />}
      </div>
      {shown && <NoteQuickSlot layout={layout} slotRef={slot} quickRef={quickRef} projectId={projectId} path={path} beforeSend={beforeSend} sendWait={sendWait} draftRestrictions={draftRestrictions} />}
    </>
  );
}
