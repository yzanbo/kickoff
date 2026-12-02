import "./NoteFileView.css";
import { FileX, StickyNote } from "lucide-react";
import { lazy, Suspense, useRef } from "react";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { PopOutTabButton } from "@/features/panel/ui";
import type { NoteEditorHandle } from "@/features/notes/ui/document/NoteEditor";
import { NoteSaveState } from "@/features/notes/ui/document/NoteHeadTools";
import { NoteTitleField } from "@/features/notes/ui/document/NoteTitleField";
import { useNoteEditMenu, type NoteChatTargets } from "@/features/notes/ui/document/useNoteEditMenu";
import { offersQuickLook, type NoteFrameContent } from "./noteViewerModel";
import { NoteOutsideButtons, NoteRevealButton } from "./NoteOutsideButtons";
import { NoteQuickLookGuide } from "./NoteQuickLookGuide";
import { useNoteFile } from "./useNoteFile";

// 表示の部品は種類ごとに、開いたときに初めて読み込む（画像だけを見る人に PDF・動画の部品を読ませない）
const NoteImageView = lazy(() => import("./NoteImageView"));
const NotePdfView = lazy(() => import("./NotePdfView"));
const NoteMediaView = lazy(() => import("./NoteMediaView"));
// Word・PowerPoint の閉じた枠（部品のスクリプトは、さらに開いたときに種類ごとに読む）
const NoteOfficeView = lazy(() => import("./NoteOfficeView"));

/** 足す先のチャットはまだない（ノートのチャット・チャットに足すは Markdown・HTML のノートだけ） */
const NO_TARGETS: NoteChatTargets = { chats: [], newChat: null };

/** 欄の中に出さず、クイックルック・既定のアプリへ案内する種類と、その文（quicklook は開いたときに 1 回だけクイックルックを出す） */
const HAND_OFF_MESSAGES: Partial<Record<NoteFrameContent, string>> = {
  xlsx: "Excel の表は、ここでは表示できません。クイックルックで見るか、既定のアプリで開いてください。",
  quicklook: "この種類のファイルは、ここでは表示できないので、クイックルックで見ます。既定のアプリで開くこともできます。",
};

/**
 * そのまま表示するファイル（画像・PDF・動画・音声・Word・PowerPoint。見るだけ）と、欄の中に出さないファイル（iWork・古い形式・Excel。クイックルックの案内）と、
 * 文字として読めなかったファイル（zip など・大きすぎる文字のファイル。中は案内だけ）の枠。見出しはノートと同じ並び: 題名（名前のまま。⌘S・Enter で名前を変える。隠しファイルは変えられない）・
 * 名前を書きかけている間だけ保存の様子・（Office とクイックルックの種類は「クイックルックで見る」）「Finder で表示」「既定のアプリで開く」・右サイドバーで開く・別ウィンドウで開く。題名の右クリックはノートと同じメニュー（クリップボード・Finder で表示）。
 * 中身はコアがそのまま流すファイルを要素の src で読み、一覧の時刻が変わったら（外で直された）読み直す。動かした・ゴミ箱に入れたときのタブの付け替えはノートと同じ（appHosts）
 */
export function NoteFileView({
  viewer,
  projectId,
  area,
  path,
  dir,
  onRenamed,
  onOpenInSidebar,
}: {
  viewer: NoteFrameContent;
  projectId: number;
  area: NoteArea;
  path: string;
  /** ノートのフォルダ（絶対パス。Finder で表示・既定のアプリで開くに渡すパスを作る） */
  dir: string;
  onRenamed: (path: string) => void;
  onOpenInSidebar?: () => void;
}) {
  const file = useNoteFile({ projectId, area, path, onRenamed });
  const name = baseName(path);
  const absolute = `${dir}/${path}`;
  const editor = useRef<NoteEditorHandle | null>(null);
  const editMenu = useNoteEditMenu(editor, NO_TARGETS, absolute);
  const handOff = HAND_OFF_MESSAGES[viewer];
  return (
    <div className="note-view">
      <header className="note-head bar">
        <NoteTitleField path={path} title={file.title} savedTitle={file.savedTitle} onTitle={file.setTitle} onSave={file.saveNow} editMenu={editMenu} readOnly={file.readOnly} />
        <NoteSaveState status="saved" titleChanged={file.titleChanged} shown={file.titleChanged} savable={file.titleChanged} onSave={file.saveNow} />
        <NoteOutsideButtons file={absolute} quickLook={offersQuickLook(viewer)} />
        {onOpenInSidebar && <IconButton icon={StickyNote} label="右サイドバーのノートで開く" title="このファイルを右サイドバーのノートで開きます" onClick={onOpenInSidebar} />}
        <PopOutTabButton />
      </header>
      {/* ノートのチャットの欄は、ノート（NoteView）と同じくこの中の横に並べる */}
      <div className="note-body">
        {viewer === "binary" || viewer === "tooLarge" ? (
          // 中で表示できないので、ほかのアプリで開いてもらう（見出しの「既定のアプリで開く」か、Finder で表示して選ぶ）
          <EmptyState icon={FileX} title={viewer === "binary" ? "ここでは表示できないファイルです" : "大きすぎるので、ここでは開けません"} actions={<NoteRevealButton file={absolute} />}>
            <p>既定のアプリで開くか、Finder で表示してほかのアプリで開いてください。</p>
          </EmptyState>
        ) : file.missing ? (
          <EmptyState icon={FileX} title="このファイルは見つかりません">
            <p>動かされたか、消されました。</p>
          </EmptyState>
        ) : !file.loaded ? (
          <p className="muted small note-message">読み込み中…</p>
        ) : handOff !== undefined ? (
          <NoteQuickLookGuide file={absolute} name={name} message={handOff} auto={viewer === "quicklook"} />
        ) : (
          <Suspense fallback={<p className="muted small note-message">表示の準備中…</p>}>
            {viewer === "image" ? (
              <NoteImageView url={file.url} name={name} />
            ) : viewer === "pdf" ? (
              <NotePdfView url={file.url} name={name} />
            ) : viewer === "video" || viewer === "audio" ? (
              <NoteMediaView url={file.url} name={name} kind={viewer} />
            ) : viewer === "docx" || viewer === "pptx" ? (
              // 版が変わったら（外で直された）枠ごと作り直す（1 つの枠で描くのは 1 回だけ。読んだ枠は窓の守りがどこへも移らせない）
              <NoteOfficeView key={file.url} kind={viewer} url={file.url} name={name} file={absolute} />
            ) : null}
          </Suspense>
        )}
      </div>
      {editMenu.element}
    </div>
  );
}
