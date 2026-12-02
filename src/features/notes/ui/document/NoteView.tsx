import "./NoteView.css";
import { StickyNote } from "lucide-react";
import { noteKindOf } from "@shared/notes/kinds";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteArea } from "@shared/notes/areas";
import { lazy, Suspense, useEffect, useRef } from "react";
import { cx } from "@/foundation/ui/lib/cx";
import { registerNoteSelection } from "@/features/userView/ui";
import { storage } from "@/features/notes/ui/storage";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { AddToChat } from "@/foundation/ui/kit/icons";
import { usePageFind } from "@/foundation/ui/kit/usePageFind";
import { openEditorFind } from "@/foundation/ui/code/editorFind";
import { PopOutTabButton } from "@/features/panel/ui";
import { HtmlNotePage, type HtmlNotePageHandle } from "./HtmlNotePage";
import type { NoteEditorHandle } from "./NoteEditor";
import type { NoteChatHandle } from "@/features/notes/ui/chat/NoteChat";
import { NoteChatPane, NoteQuickSlot } from "@/features/notes/ui/chat/NoteChatPane";
import { NoteChatToggle } from "@/features/notes/ui/chat/NoteChatToggle";
import { useNoteChatLayout } from "@/features/notes/ui/chat/useNoteChatLayout";
import { useNoteChatTargets } from "./noteChatTargets";
import { NoteSelectionAttach } from "./NoteSelectionAttach";
import { subscribeNoteReveal, takeNoteReveal } from "@/features/notes/ui/noteReveal";
import { useNoteDocument } from "./useNoteDocument";
import { useNoteLinkOpener } from "./useNoteLinkOpener";
import { NoteImagesProvider } from "@/features/remoteImages/ui";
import { DocumentConflictBar } from "@/foundation/ui/document/DocumentConflictBar";
import { useNoteEditMenu } from "./useNoteEditMenu";
import { NoteReadOnlyTag, NoteSaveState, NoteViewToggle } from "./NoteHeadTools";
import { NoteTitleField } from "./NoteTitleField";
import { useNoteTitle } from "./useNoteTitle";
import { isTextViewer, noteViewerOf, type NoteTextViewer } from "./viewers/noteViewerModel";
import { NoteFileView } from "./viewers/NoteFileView";
import { NoteOutsideButtons } from "./viewers/NoteOutsideButtons";

// 編集の部品（CodeMirror）は大きいので、ノートを開いたときに初めて読み込む。CSV の表も表で見るときだけ、Excel の表も Excel を開いたときだけ
const NoteEditor = lazy(() => import("./NoteEditor"));
const NoteCsvTable = lazy(() => import("./viewers/NoteCsvTable"));
const NoteXlsxView = lazy(() => import("./viewers/NoteXlsxView"));

interface NoteViewProps {
  projectId: number;
  area: NoteArea;
  path: string;
  /** ノートのフォルダ（絶対パス） */
  dir: string;
  onRenamed: (path: string) => void;
  onOpenNote: (path: string) => void;
  attachTo?: number | null;
  /** あれば見出しに「右サイドバーのノートで開く」（DB クライアントの手順ノートのタブ） */
  onOpenInSidebar?: () => void;
}

/**
 * 開いたファイル（ノートのタブ・チャットの右の欄・別ウィンドウ）。描く部品は種類で分ける（noteViewerOf）:
 * 画像・PDF・動画・音声・Word・PowerPoint はそのまま表示する枠（NoteFileView。見るだけ）、Excel はシートの表（NoteXlsxView。簡単な書き換え）、
 * ノート・文字のファイル・CSV はノートの編集の部品（NoteDocumentView。文字として読めなければ枠の中の「表示できない」）
 */
export function NoteView(props: NoteViewProps) {
  const viewer = noteViewerOf(props.path);
  if (isTextViewer(viewer)) return <NoteDocumentView {...props} viewer={viewer} />;
  const { projectId, area, path, dir, onRenamed, onOpenInSidebar } = props;
  if (viewer === "xlsx") {
    return (
      // ファイルが替われば（名前の変更も。中身は変える前に保存する）読み込んだブックごと作り直す（前のブックの指紋・書きかけを持ち越さない）
      <Suspense fallback={<p className="muted small note-message">表示の準備中…</p>}>
        <NoteXlsxView key={`${projectId}:${area}:${path}`} projectId={projectId} area={area} path={path} dir={dir} onRenamed={onRenamed} onOpenInSidebar={onOpenInSidebar} />
      </Suspense>
    );
  }
  return <NoteFileView viewer={viewer} projectId={projectId} area={area} path={path} dir={dir} onRenamed={onRenamed} onOpenInSidebar={onOpenInSidebar} />;
}

/**
 * 開いているノート（見出しに題名（すぐ後ろに拡張子を続け、ファイル名と同じに見せる）とフォルダ・保存の様子・保存・表示の切り替え。Finder で表示は、本文の右クリックとノートのタブの一覧の右クリックに）。
 * 表示は Markdown（Obsidian のライブプレビューと同じ。カーソルの行だけ記号を見せる）/ そのまま（記号もそのまま）。
 * HTML のノート（.html）は、ページ（描いた見た目。書けない）/ ソース（HTML をそのまま書く）。ソースの編集の部品はページの間も隠して置く（元に戻す履歴を残す）。
 * 書いた所で ⌘S で保存する（書いている間は保存しない。まだ保存していない書きかけは残り、離れるときに聞く）。
 * 題名はいつでも書き換えられる欄（押せばそのままキャレットが入る。入力の画面に切り替えない）で、本文と同じく ⌘S（題名の欄では Enter も）で
 * 本文を保存してからファイルの名前を変える（onRenamed に変えたあとのパス。開いている側がパスを付け替える）。Esc で元の題名に戻す。
 * HTML のノートのページのリンクがノートのフォルダの中を指すとき、ノートなら onOpenNote（開いている側が同じ場所で開く）、フォルダ・ノートでないファイルは Finder で表示する。
 * attachTo（チャットの右の欄・別ウィンドウで開いたとき、開いたチャット）があれば、見出しのボタン・本文の右クリックで、
 * ノート全体（選んでいれば、その部分の引用）をそのチャットの入力欄に追加する（ノート全体は押した時点の写しの札）。本文で文を選ぶと、上のボタン（開いたチャット・ノートのチャット。ノートのタブではノートのチャットだけ）ですぐ引用を足せる。
 * ノートのチャットの欄を閉じている間は、下にこのノートを AI に直してもらう入力欄（NoteQuickChat）を出す（隠すこともできる。storage.settings.quickChatHidden）。
 * AI に見せないノート（area が ai_hidden）は、AI に渡す操作（ノートのチャット・下の入力欄・チャットに足す・引用・利用者が見ているものの選んだ文・issue にする）を出さない。
 * 文字のファイル（viewer が text）は表示の切り替えを出さず、いつも元の文字のまま書く。CSV・TSV（csv）は表 / 元の文字を切り替え（表は書けず、元の文字で書いて ⌘S）、
 * 表に戻すと書きかけから表を作り直す。ノートでないファイルの見出しには「Finder で表示」「既定のアプリで開く」も置く。
 * 隠しファイルは見るだけ（書けない部品・題名・「見るだけ」の印。⌘S・書きかけを残す・離れる前の確かめもない）。文字として読めないファイルは枠（NoteFileView）の中の案内にする
 */
function NoteDocumentView({ projectId, area, path, dir, onRenamed, onOpenNote, attachTo = null, onOpenInSidebar, viewer }: NoteViewProps & { viewer: NoteTextViewer }) {
  const readOnly = isHiddenNotePath(path);
  const doc = useNoteDocument(projectId, area, path, readOnly);
  const aiHidden = area === "ai_hidden";
  // 編集の部品を外から動かす口（右クリックのメニュー）と、ノートのチャットの欄を動かす口（チャットに追加）
  const editor = useRef<NoteEditorHandle | null>(null);
  const chat = useRef<NoteChatHandle | null>(null);
  const pageHandle = useRef<HtmlNotePageHandle | null>(null);
  // ノートのチャットの欄の見え方（開閉・置き場所・大きさ・閉じている間のピルと送信待ち）
  const { body, pane: chatPane, quickRef, ...layout } = useNoteChatLayout();
  const { chatOpen, setChatOpen } = layout;
  // 足す先のチャット（開いたチャット・ノートのチャット）。本文の右クリック・本文で選んだときの上のボタン・見出しの「…に追加」のボタンから
  const file = `${dir}/${path}`;
  const targets = useNoteChatTargets({ projectId, area, file, path, attachTo, save: doc.save, noteChat: chat, openNoteChat: () => setChatOpen(true) });
  // AI に見せないノートは「issue にする」も出さない（issue は AI が gh で読め、公開のリポジトリなら外にも出るため）
  const editMenu = useNoteEditMenu(editor, targets, file, aiHidden ? undefined : { projectId, body: () => doc.text() ?? "" });
  // 頼まれた行へ移る（⌘K の「ノート内の文言」から。開いているときは知らせで、これから開くときは編集の部品ができたときに）
  const reveal = () => {
    if (!editor.current) return;
    const line = takeNoteReveal(projectId, area, path);
    if (line !== null) editor.current.revealLine(line);
  };
  // 編集の部品ができたときは、一拍おいてから受け取る（作ってすぐ作り直されることがある（開発の StrictMode）。古い部品で受け取って消さないように）
  const revealSoon = () => void setTimeout(reveal, 0);
  useEffect(() => subscribeNoteReveal(projectId, area, path, reveal), [projectId, area, path]);
  // ⌘F（ピントが本文の外にあるとき）: 本文のエディタの検索の欄を開く（HTML のページで見ているときは、ページの外の文字を探す欄）
  const viewRef = useRef<HTMLDivElement>(null);
  const find = usePageFind(viewRef, { native: openEditorFind, placeholder: viewer === "document" ? "このノートを検索" : "このファイルを検索", className: "page-find" });
  // 題名（⌘S・保存のボタン・⌘⇧S で、本文を保存してから題名が変わっていればファイルの名前を変える。離れる前の確かめでも数える）
  const { title, setTitle, savedTitle, titleChanged, saveNow } = useNoteTitle({ projectId, area, path, save: () => doc.save(), rename: doc.rename, onRenamed });
  // ノートのチャットで送る前に、書きかけの本文を保存する（AI はファイルを読むので。保存できなければ送らない）
  const saveBeforeSend = async () => {
    if (!(await doc.save())) throw new Error("ノートを保存できなかったので送りませんでした（ほかで変わっていれば、上の案内で読み直すか上書きしてから送ってください）");
  };
  // リンクの開き方（Markdown のノートのリンクの小窓・⌘ ＋クリックと、HTML のノートのページでノートのフォルダの中へのリンクを押したとき）
  const links = useNoteLinkOpener({ projectId, area, path, dir, onOpenNote });
  const openLink = links.openInNotes;
  const [noteView, setNoteView] = useSetting(storage.settings.view);
  const [csvView, setCsvView] = useSetting(storage.settings.csvView);
  const noteKind = noteKindOf(path);
  // 編集の部品の種類（文字のファイルと CSV の元の文字は、Markdown の飾りも言語もない text）
  const kind = viewer === "document" ? noteKind : "text";
  const [view, setView] = viewer === "csv" ? [csvView, setCsvView] : [noteView, setNoteView];
  // HTML のノートをページ・CSV を表で見ているか（中身は、いま書いてあるもの。表示を切り替えた・読み直したときに描き直す）
  const page = kind === "html" && view === "preview";
  const table = viewer === "csv" && view === "preview";
  const unreadable = doc.file && (doc.file.binary || doc.file.truncated);
  // 選んでいる文（利用者が見ているものの知らせが読む。AI の get_user_view。AI に見せないノートは渡さない）
  useEffect(() => (aiHidden ? undefined : registerNoteSelection(projectId, path, () => editor.current?.selectedText() ?? "")), [projectId, path, aiHidden]);
  // ノートのチャット・下の入力欄を出すか（読めたノートで、AI に見せないノートでないとき。読めないファイルは下で枠に替える）
  const withChat = doc.initial !== null && !aiHidden;
  // 見るだけのファイルは何も保存しない（⌘S も効かせない）
  const save = readOnly ? () => {} : saveNow;
  // 文字として読めない種類（zip など）・大きすぎる文字のファイルは、画像などと同じ枠の中の案内にする（編集の見出しを出さない）
  if (doc.file && unreadable) {
    return <NoteFileView viewer={doc.file.binary ? "binary" : "tooLarge"} projectId={projectId} area={area} path={path} dir={dir} onRenamed={onRenamed} onOpenInSidebar={onOpenInSidebar} />;
  }

  return (
    <div
      ref={viewRef}
      className="note-view"
      style={aiHidden ? undefined : layout.findStyle}
    >
      {find}
      <header className="note-head bar">
        <NoteTitleField path={path} title={title} savedTitle={savedTitle} onTitle={setTitle} onSave={save} editMenu={editMenu} readOnly={readOnly} />
        {readOnly ? <NoteReadOnlyTag /> : <NoteSaveState status={doc.status} titleChanged={titleChanged} shown={doc.initial !== null} savable={doc.initial !== null} onSave={saveNow} />}
        {viewer !== "text" && <NoteViewToggle kind={viewer === "csv" ? "csv" : noteKind} value={view} onChange={setView} />}
        {targets.main && doc.initial !== null && (
          <IconButton icon={AddToChat} label={`${targets.main.name}に追加`} title="このノートの押した時点の中身を、開いたチャットの入力欄に札で足します（送ると AI が写しを読みます。元のノートを直してほしいときはそう頼んでください）" onClick={() => targets.main?.add("", null)} />
        )}
        {withChat && (
          <NoteChatToggle open={chatOpen} quickHidden={layout.quickHidden} onOpenChange={setChatOpen} onQuickHiddenChange={layout.setQuickHidden} />
        )}
        {viewer !== "document" && <NoteOutsideButtons file={file} />}
        {onOpenInSidebar && <IconButton icon={StickyNote} label="右サイドバーのノートで開く" title="このノートを右サイドバーのノートで開きます" onClick={onOpenInSidebar} />}
        {/* 右の欄のタブのときだけ、右端に「別ウィンドウで開く」 */}
        <PopOutTabButton />
      </header>
      {doc.status === "conflict" && (
        <DocumentConflictBar onReload={() => void doc.reload()} onOverwrite={() => void doc.save({ force: true })}>
          開いたあとで、ほかでこのノートが変わりました（チャットからの追記・ほかのアプリなど）。
        </DocumentConflictBar>
      )}
      {doc.saveError && <ErrorText message={doc.saveError} className="note-message" />}
      <div
        ref={body}
        className={cx("note-body", withChat && "with-chat", withChat && layout.bodyClassName)}
        style={withChat ? layout.bodyStyle : undefined}
      >
        {doc.loadError ? (
          <ErrorText message={doc.loadError} className="note-message" />
        ) : doc.initial === null ? (
          <p className="muted small note-message">読み込み中…</p>
        ) : (
          <>
            {page && <HtmlNotePage projectId={projectId} area={area} path={path} html={doc.text() ?? doc.initial} onContextMenu={editMenu.open} onSave={save} onOpenLink={openLink} handleRef={pageHandle} />}
            {table && (
              <Suspense fallback={<p className="muted small note-message">表の準備中…</p>}>
                <NoteCsvTable text={doc.text() ?? doc.initial} path={path} onSave={save} onContextMenu={editMenu.open} />
              </Suspense>
            )}
            {/* 画像の描き方（ノートのフォルダの中はそのまま・外の画像は押して許可したホストだけ。許可はノートごと） */}
            {/* 外の画像の許可はふつうのノートのパスで覚えるので、AI に見せないノートでは外の画像を読まない（同じパスのふつうのノートの許可を使わない） */}
            <NoteImagesProvider projectId={projectId} path={path} localUrl={links.imageUrl} remote={!aiHidden}>
              <Suspense fallback={<p className="muted small note-message">編集の準備中…</p>}>
                <NoteEditor
                  key={`${path}:${doc.revision}`}
                  initialValue={doc.initial}
                  kind={kind}
                  preview={view === "preview"}
                  hidden={page || table}
                  readOnly={readOnly}
                  onChange={doc.setText}
                  onSave={save}
                  handleRef={editor}
                  onContextMenu={editMenu.open}
                  onReady={revealSoon}
                  linkOpener={links.opener}
                />
              </Suspense>
            </NoteImagesProvider>
            {editMenu.element}
            {!aiHidden && <NoteSelectionAttach targets={targets} file={file} editor={editor} page={page ? pageHandle : null} />}
            {!aiHidden && <NoteChatPane layout={layout} paneRef={chatPane} projectId={projectId} path={path} beforeSend={saveBeforeSend} handleRef={chat} />}
          </>
        )}
      </div>
      {withChat && <NoteQuickSlot layout={layout} quickRef={quickRef} projectId={projectId} path={path} beforeSend={saveBeforeSend} />}
    </div>
  );
}
