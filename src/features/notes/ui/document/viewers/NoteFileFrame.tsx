import { FileX, StickyNote } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { PopOutTabButton } from "@/features/panel/ui";
import type { NoteEditorHandle } from "@/features/notes/ui/document/NoteEditor";
import { NoteTitleField } from "@/features/notes/ui/document/NoteTitleField";
import { useNoteEditMenu } from "@/features/notes/ui/document/useNoteEditMenu";
import { NO_TARGETS } from "@/features/notes/ui/document/noteChatTargets";
import { NoteChatBody, NoteChatHeadToggle, useNoteChat } from "@/features/notes/ui/chat/NoteChatBody";
import { noteSharesWithAi } from "./noteViewerModel";
import { NoteOutsideButtons } from "./NoteOutsideButtons";
import { NoteHeadMore, useNoteHeadFit } from "@/features/notes/ui/document/NoteHeadMore";
import { cx } from "@/foundation/ui/lib/cx";
import type { useNoteFile } from "./useNoteFile";

type NoteFileState = ReturnType<typeof useNoteFile>;

/**
 * そのまま表示するファイル（NoteFileView）と Excel（NoteXlsxView）の枠に要るもの: 名前・ファイルの絶対パス（Finder で表示・既定のアプリで開くに渡す）・
 * 題名の右クリックのメニュー（ノートと同じ。写しをチャットに足す項目は出さない）・ノートのチャット（一覧にあるファイルで、AI に見せないノート・隠しファイルでないとき。
 * save は送る前に書きかけを保存する。見るだけのファイルは省く）
 */
export function useNoteFileFrame({ area, path, dir, file, save }: { area: NoteArea; path: string; dir: string; file: NoteFileState; save?: () => Promise<boolean> }) {
  const absolute = `${dir}/${path}`;
  // 編集の部品はないが、メニューは編集の部品の API を受けるので、空のまま渡す
  const editor = useRef<NoteEditorHandle | null>(null);
  const editMenu = useNoteEditMenu(editor, NO_TARGETS, absolute);
  const chat = useNoteChat({ shown: file.loaded && !file.missing && noteSharesWithAi(area, path), save });
  return { name: baseName(path), absolute, editMenu, chat };
}

/**
 * そのまま表示するファイルと Excel の枠。見出しはノートと同じ並び: 題名（名前のまま。⌘S・Enter で名前を変える。隠しファイルは変えられない）・
 * 保存の様子（saveState）・ノートのチャットの吹き出し・（quickLook なら「クイックルックで見る」）「Finder で表示」「既定のアプリで開く」・ツールパネルで開く・別ウィンドウで開く。
 * 見出しの下に知らせ（notices）、その下に中身（children。包み、ノートのチャットの欄を横に並べても中は縦に並べたまま描く）
 */
export function NoteFileFrame({
  frame,
  file,
  projectId,
  path,
  saveState,
  quickLook,
  notices,
  onOpenInToolPanel,
  children,
}: {
  frame: ReturnType<typeof useNoteFileFrame>;
  file: NoteFileState;
  projectId: number;
  path: string;
  saveState: ReactNode;
  quickLook: boolean;
  notices?: ReactNode;
  onOpenInToolPanel?: () => void;
  children: ReactNode;
}) {
  const { absolute, editMenu, chat } = frame;
  // 狭くて見出しに入らないときは、外へ開く操作を「…」へ移す（ノートの見出しと同じ。保存の様子・チャットの有無が変わったら測り直す）
  const { ref: headRef, ...headFit } = useNoteHeadFit([file.titleChanged, file.readOnly, chat.shown, Boolean(onOpenInToolPanel)].join("|"));
  return (
    <div className="note-view">
      <header ref={headRef} className={cx("note-head bar", headFit.className)}>
        <NoteTitleField path={path} title={file.title} savedTitle={file.savedTitle} onTitle={file.setTitle} onSave={file.saveNow} editMenu={editMenu} readOnly={file.readOnly} />
        {saveState}
        <NoteChatHeadToggle chat={chat} />
        {!headFit.moveOutside && <NoteOutsideButtons file={absolute} quickLook={quickLook} />}
        {!headFit.moveOutside && onOpenInToolPanel && <IconButton icon={StickyNote} label="ツールパネルのノートで開く" title="このファイルをツールパネルのノートで開きます" onClick={onOpenInToolPanel} />}
        {headFit.moveOutside && <NoteHeadMore outside={{ file: absolute, quickLook }} onOpenInToolPanel={onOpenInToolPanel} moveAll={headFit.moveAll} />}
        <PopOutTabButton />
      </header>
      {notices}
      <NoteChatBody chat={chat} projectId={projectId} path={path}>
        <div className="note-file-content">{children}</div>
      </NoteChatBody>
      {editMenu.element}
    </div>
  );
}

/** 一覧にない（動かされた・消された）ファイルの案内 */
export function NoteMissingFile() {
  return (
    <EmptyState icon={FileX} title="このファイルは見つかりません">
      <p>動かされたか、消されました。</p>
    </EmptyState>
  );
}
