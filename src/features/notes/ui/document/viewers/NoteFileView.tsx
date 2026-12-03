import "./NoteFileView.css";
import { FileX } from "lucide-react";
import { lazy, Suspense, useRef } from "react";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import type { NoteEditorHandle } from "@/features/notes/ui/document/NoteEditor";
import { NoteSaveState } from "@/features/notes/ui/document/NoteHeadTools";
import { useNoteEditMenu } from "@/features/notes/ui/document/useNoteEditMenu";
import { NO_TARGETS } from "@/features/notes/ui/document/noteChatTargets";
import { NoteChatBody, useNoteChat } from "@/features/notes/ui/chat/NoteChatBody";
import { noteSharesWithAi, offersQuickLook, type NoteFrameContent } from "./noteViewerModel";
import { NoteFileHead } from "./NoteFileHead";
import { NoteRevealButton } from "./NoteOutsideButtons";
import { NoteQuickLookGuide } from "./NoteQuickLookGuide";
import { useNoteFile } from "./useNoteFile";

// 表示の部品は種類ごとに、開いたときに初めて読み込む（画像だけを見る人に PDF・動画の部品を読ませない）
const NoteImageView = lazy(() => import("./NoteImageView"));
const NotePdfView = lazy(() => import("./NotePdfView"));
const NoteMediaView = lazy(() => import("./NoteMediaView"));
// Word・PowerPoint の閉じた枠（部品のスクリプトは、さらに開いたときに種類ごとに読む）
const NoteOfficeView = lazy(() => import("./NoteOfficeView"));

/** 欄の中に出さず、クイックルック・既定のアプリへ案内する種類の文（開いたときに 1 回だけクイックルックを出す） */
const HAND_OFF_MESSAGE = "この種類のファイルは、ここでは表示できないので、クイックルックで見ます。既定のアプリで開くこともできます。";

/**
 * そのまま表示するファイル（画像・PDF・動画・音声・Word・PowerPoint。見るだけ）と、欄の中に出さないファイル（iWork・古い形式。クイックルックの案内）と、
 * 文字として読めなかったファイル（zip など・大きすぎる文字のファイル。中は案内だけ）の枠。見出しは NoteFileHead（名前を書きかけている間だけ保存の様子）。題名の右クリックはノートと同じメニュー（クリップボード・Finder で表示。
 * 写しをチャットに足す項目は出さない）。ノートのチャットはノートと同じに置く（一覧にあるファイルで、AI に見せないノート・隠しファイルでないとき。見るだけなので送る前に保存するものはない）。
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
  const chat = useNoteChat({ shown: file.loaded && !file.missing && noteSharesWithAi(area, path) });
  return (
    <div className="note-view">
      <NoteFileHead
        path={path}
        file={file}
        absolute={absolute}
        editMenu={editMenu}
        saveState={<NoteSaveState status="saved" titleChanged={file.titleChanged} shown={file.titleChanged} savable={file.titleChanged} onSave={file.saveNow} />}
        quickLook={offersQuickLook(viewer)}
        chat={chat}
        onOpenInSidebar={onOpenInSidebar}
      />
      {/* 中身は包み、ノートのチャットの欄を横に並べても中は縦に並べたまま描く */}
      <NoteChatBody chat={chat} projectId={projectId} path={path}>
        <div className="note-file-content">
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
          ) : viewer === "quicklook" ? (
            <NoteQuickLookGuide file={absolute} name={name} message={HAND_OFF_MESSAGE} auto />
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
      </NoteChatBody>
      {editMenu.element}
    </div>
  );
}
