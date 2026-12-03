import { StickyNote } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { PopOutTabButton } from "@/features/panel/ui";
import { NoteTitleField } from "@/features/notes/ui/document/NoteTitleField";
import type { useNoteEditMenu } from "@/features/notes/ui/document/useNoteEditMenu";
import { NoteChatHeadToggle, type useNoteChat } from "@/features/notes/ui/chat/NoteChatBody";
import { NoteOutsideButtons } from "./NoteOutsideButtons";
import type { useNoteFile } from "./useNoteFile";

/**
 * そのまま表示するファイル（NoteFileView）と Excel（NoteXlsxView）の見出し。ノートと同じ並び: 題名（名前のまま。⌘S・Enter で名前を変える。隠しファイルは変えられない）・
 * 保存の様子（saveState）・ノートのチャットの吹き出し・（Office とクイックルックの種類は「クイックルックで見る」）「Finder で表示」「既定のアプリで開く」・右サイドバーで開く・別ウィンドウで開く
 */
export function NoteFileHead({
  path,
  file,
  absolute,
  editMenu,
  saveState,
  quickLook,
  chat,
  onOpenInSidebar,
}: {
  path: string;
  file: ReturnType<typeof useNoteFile>;
  /** ファイルの絶対パス（Finder で表示・既定のアプリで開くに渡す） */
  absolute: string;
  editMenu: ReturnType<typeof useNoteEditMenu>;
  saveState: ReactNode;
  quickLook: boolean;
  chat: ReturnType<typeof useNoteChat>;
  onOpenInSidebar?: () => void;
}) {
  return (
    <header className="note-head bar">
      <NoteTitleField path={path} title={file.title} savedTitle={file.savedTitle} onTitle={file.setTitle} onSave={file.saveNow} editMenu={editMenu} readOnly={file.readOnly} />
      {saveState}
      <NoteChatHeadToggle chat={chat} />
      <NoteOutsideButtons file={absolute} quickLook={quickLook} />
      {onOpenInSidebar && <IconButton icon={StickyNote} label="右サイドバーのノートで開く" title="このファイルを右サイドバーのノートで開きます" onClick={onOpenInSidebar} />}
      <PopOutTabButton />
    </header>
  );
}
