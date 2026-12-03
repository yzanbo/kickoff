import "./NoteSheet.css";
import { FileX } from "lucide-react";
import { useRef } from "react";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { DocumentConflictBar } from "@/foundation/ui/document/DocumentConflictBar";
import { EmptyState } from "@/foundation/ui/kit/EmptyState";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Notice } from "@/foundation/ui/kit/Notice";
import type { NoteEditorHandle } from "@/features/notes/ui/document/NoteEditor";
import { NoteReadOnlyTag, NoteSaveState } from "@/features/notes/ui/document/NoteHeadTools";
import { useNoteEditMenu } from "@/features/notes/ui/document/useNoteEditMenu";
import { NO_TARGETS } from "@/features/notes/ui/document/noteChatTargets";
import { NoteChatBody, useNoteChat } from "@/features/notes/ui/chat/NoteChatBody";
import { officeHandOffMessage } from "./noteOfficeModel";
import { noteSharesWithAi } from "./noteViewerModel";
import { NoteFileHead } from "./NoteFileHead";
import { NoteOpenInAppButton } from "./NoteOutsideButtons";
import { NoteQuickLookGuide } from "./NoteQuickLookGuide";
import NoteXlsxTable from "./NoteXlsxTable";
import { xlsxLockedMessage } from "./xlsxSheetModel";
import { useXlsxBook } from "./useXlsxBook";

/**
 * Excel のブック（.xlsx）。見出しは NoteFileHead（保存の様子・⌘S。名前の変更も中身を保存してから）、下にシートの表（NoteXlsxTable）。
 * 書いたら未保存で、⌘S で保存する（コアは書く前に元の写しを Kickoff のゴミ箱に控える）。ほかで変わったら、書きかけがなければ読み直し、あればノートと同じ帯で選ぶ。
 * 保存すると消える部品（グラフ・図形・ピボット・マクロなど）があるブックと隠しファイルは見るだけ（部品があれば帯で案内し、既定のアプリへ）。
 * 大きすぎる・読めないブックはクイックルックの案内。ノートのチャットはノートと同じに置き、送る前に書きかけを保存する（写しをチャットに足す項目は出さない）。
 * Excel を開いたときだけ読み込む（default export。exceljs はさらに中身を読むときに読む）
 */
export default function NoteXlsxView({
  projectId,
  area,
  path,
  dir,
  onRenamed,
  onOpenInSidebar,
}: {
  projectId: number;
  area: NoteArea;
  path: string;
  /** ノートのフォルダ（絶対パス） */
  dir: string;
  onRenamed: (path: string) => void;
  onOpenInSidebar?: () => void;
}) {
  const book = useXlsxBook({ projectId, area, path, onRenamed });
  const { file, load } = book;
  const name = baseName(path);
  const absolute = `${dir}/${path}`;
  const editor = useRef<NoteEditorHandle | null>(null);
  const editMenu = useNoteEditMenu(editor, NO_TARGETS, absolute);
  const chat = useNoteChat({ shown: file.loaded && !file.missing && noteSharesWithAi(area, path), save: () => book.save() });
  const locked = book.lossy.length > 0;
  const ready = load.status === "ready";
  // 中身を書けない（隠しファイル・消える部品がある）ときも、名前の変更の未保存は出す
  const contentStatus = book.editable ? book.status : "saved";
  const saveState = (
    <>
      {(file.readOnly || locked) && <NoteReadOnlyTag tip={locked && !file.readOnly ? xlsxLockedMessage(book.lossy) : undefined} />}
      {!file.readOnly && (
        <NoteSaveState status={contentStatus} titleChanged={file.titleChanged} shown={book.editable || file.titleChanged} savable={book.editable || file.titleChanged} onSave={file.saveNow} />
      )}
    </>
  );
  return (
    <div className="note-view">
      <NoteFileHead path={path} file={file} absolute={absolute} editMenu={editMenu} saveState={saveState} quickLook chat={chat} onOpenInSidebar={onOpenInSidebar} />
      {book.status === "conflict" && (
        <DocumentConflictBar onReload={book.reload} onOverwrite={() => void book.save({ force: true })}>
          開いたあとで、ほかでこのブックが変わりました（Excel・ほかのアプリなど）。
        </DocumentConflictBar>
      )}
      {book.saveError && <ErrorText message={book.saveError} className="note-message" />}
      {ready && locked && !file.readOnly && (
        <Notice look="band" className="note-sheet-locked" role="status">
          <span>{xlsxLockedMessage(book.lossy)}</span>
          <NoteOpenInAppButton file={absolute} size="sm" />
        </Notice>
      )}
      <NoteChatBody chat={chat} projectId={projectId} path={path}>
        <div className="note-file-content">
          {file.missing ? (
            <EmptyState icon={FileX} title="このファイルは見つかりません">
              <p>動かされたか、消されました。</p>
            </EmptyState>
          ) : load.status === "tooLarge" || load.status === "failed" ? (
            <NoteQuickLookGuide file={absolute} name={name} message={officeHandOffMessage("xlsx", load)} />
          ) : !ready || !book.view ? (
            <p className="muted small note-message">{ready ? "表示できるシートがありません。" : "読み込み中…"}</p>
          ) : (
            <NoteXlsxTable
              view={book.view}
              sheets={book.sheets}
              sheet={book.sheet}
              editable={book.editable}
              progressKey={`${path}:${book.sheet}`}
              onSelectSheet={book.selectSheet}
              editTextAt={book.editTextAt}
              onCommit={book.setCell}
              onAddRow={book.addRow}
              onSave={file.saveNow}
              onContextMenu={editMenu.open}
            />
          )}
        </div>
      </NoteChatBody>
      {editMenu.element}
    </div>
  );
}
