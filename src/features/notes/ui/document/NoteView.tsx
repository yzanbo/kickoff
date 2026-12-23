import "./NoteView.css";
import { StickyNote } from "lucide-react";
import { baseName } from "@shared/foundation/path";
import { noteKindOf } from "@shared/notes/kinds";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteArea } from "@shared/notes/areas";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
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
import { noteImageActions } from "./noteImageActions";
import { NoteChatBody, NoteChatHeadToggle, useNoteChat } from "@/features/notes/ui/chat/NoteChatBody";
import { useNoteChatTargets } from "./noteChatTargets";
import { NoteSelectionAttach } from "./NoteSelectionAttach";
import { subscribeNoteReveal, takeNoteReveal } from "@/features/notes/ui/noteReveal";
import { useNoteDocument } from "./useNoteDocument";
import { useNoteLinkOpener } from "./useNoteLinkOpener";
import { useRelocatedNote } from "./useRelocatedNote";
import { NoteImagesProvider } from "@/features/remoteImages/ui";
import { DocumentConflictNotice } from "@/foundation/ui/document/DocumentConflictNotice";
import { DocumentGoneNotice } from "@/foundation/ui/document/DocumentGoneNotice";
import { discardLeave, listLeave } from "@/foundation/ui/document/leaveLocal";
import { useNoteEditMenu } from "./useNoteEditMenu";
import { NoteReadOnlyTag, NoteSaveState, NoteViewToggle } from "./NoteHeadTools";
import { DrawioEditToggle } from "@/foundation/ui/kit/drawio/DrawioEditToggle";
import { NoteTitleField } from "./NoteTitleField";
import { useNoteTitle } from "./useNoteTitle";
import { isTextViewer, noteSharesWithAi, noteViewerOf, type NoteTextViewer } from "./viewers/noteViewerModel";
import { NoteFileView } from "./viewers/NoteFileView";
import { NoteOutsideButtons } from "./viewers/NoteOutsideButtons";
import { NoteHeadMore, useNoteHeadFit } from "./NoteHeadMore";
import { cx } from "@/foundation/ui/lib/cx";
import { noteDocKey } from "@/features/notes/ui/noteLeave";
import { noteAddonImpl } from "@/features/notes/ui/noteAddons";
import { noteFileUrl } from "@/features/notes/ui/notePaths";
import { NoteAudioBar } from "./NoteAudioBar";
import { useNoteExtras } from "./useNoteExtras";
import { useNoteReload } from "./useNoteReload";
import { useViewingChat } from "@/features/chat/ui";

/** 見出しの「〜に追加」の説明（見出しのボタンと「…」のメニューで同じ。ツールパネルでは「いま見ているチャットに追加」と足す先のチャット名を出す） */
const addToChatTitle = (target: { name: string; titleName?: string }) =>
  `${target.name}に追加: このノートの押した時点の中身を、${target.titleName ?? target.name}の入力欄にチップで足します（送ると AI が写しを読みます。元のノートを直してほしいときはそう頼んでください）`;

// 編集の部品（CodeMirror）は大きいので、ノートを開いたときに初めて読み込む。CSV の表も表で見るときだけ、Excel の表も Excel を開いたときだけ、
// draw.io の編集画面も図で見るときだけ
const NoteEditor = lazy(() => import("./NoteEditor"));
const NoteCsvTable = lazy(() => import("./viewers/NoteCsvTable"));
const NoteXlsxView = lazy(() => import("./viewers/NoteXlsxView"));
const DrawioEditor = lazy(() => import("@/foundation/ui/kit/drawio/DrawioEditor"));

interface NoteViewProps {
  projectId: number;
  area: NoteArea;
  path: string;
  /** ノートのフォルダ（絶対パス） */
  dir: string;
  onRenamed: (path: string) => void;
  onOpenNote: (path: string) => void;
  attachTo?: number | null;
  /** あれば見出しに「ツールパネルのノートで開く」（DB クライアントの手順ノートのタブ） */
  onOpenInToolPanel?: () => void;
}

/**
 * 開いたファイル（ノートのタブ・チャットの右の欄・別ウィンドウ）。描く部品は種類で分ける（noteViewerOf）:
 * 画像・PDF・動画・音声・Word・PowerPoint はそのまま表示する枠（NoteFileView。見るだけ）、Excel はシートの表（NoteXlsxView。簡単な書き換え）、
 * ノート・文字のファイル・CSV はノートの編集の部品（NoteDocumentView。文字として読めなければ枠の中の「表示できない」）。
 * ノートのチャットはどの部品にも同じに置く（NoteChatBody。AI に見せないノート・隠しファイルには出さない）
 */
export function NoteView(props: NoteViewProps) {
  // 外でタスクのフォルダの名前を変えた・移したら、同じ番号のタスクのいまのフォルダのノートに付け替える
  useRelocatedNote(props.projectId, props.area, props.path, props.onRenamed);
  const viewer = noteViewerOf(props.path);
  if (isTextViewer(viewer)) return <NoteDocumentView {...props} viewer={viewer} />;
  const { projectId, area, path, dir, onRenamed, onOpenInToolPanel } = props;
  if (viewer === "xlsx") {
    return (
      // ファイルが替われば（名前の変更も。中身は変える前に保存する）読み込んだブックごと作り直す（前のブックの指紋・書きかけを持ち越さない）
      <Suspense fallback={<p className="muted small note-message">表示の準備中…</p>}>
        <NoteXlsxView key={`${projectId}:${area}:${path}`} projectId={projectId} area={area} path={path} dir={dir} onRenamed={onRenamed} onOpenInToolPanel={onOpenInToolPanel} />
      </Suspense>
    );
  }
  return <NoteFileView viewer={viewer} projectId={projectId} area={area} path={path} dir={dir} onRenamed={onRenamed} onOpenInToolPanel={onOpenInToolPanel} />;
}

/**
 * 開いているノート（見出しに題名（すぐ後ろに拡張子を続け、ファイル名と同じに見せる）とフォルダ・保存の様子・保存・表示の切り替え。Finder で表示は、本文の右クリックとノートのタブの一覧の右クリックに）。
 * 表示は Markdown（Obsidian のライブプレビューと同じ。カーソルの行だけ記号を見せる）/ そのまま（記号もそのまま）。
 * HTML のノート（.html）は、ページ（描いた見た目。書けない）/ ソース（HTML をそのまま書く）。ソースの編集の部品はページの間も隠して置く（元に戻す履歴を残す）。
 * 書いた所で ⌘S で保存する（書いている間は保存しない。まだ保存していない書きかけは残り、離れるときに聞く）。
 * 題名はいつでも書き換えられる欄（押せばそのままキャレットが入る。入力の画面に切り替えない）で、本文と同じく ⌘S（題名の欄では Enter も）で
 * 本文を保存してからファイルの名前を変える（onRenamed に変えたあとのパス。開いている側がパスを付け替える）。Esc で元の題名に戻す。
 * HTML のノートのページのリンクがノートのフォルダの中を指すとき、ノートなら onOpenNote（開いている側が同じ場所で開く）、フォルダ・ノートでないファイルは Finder で表示する。
 * attachTo（チャットの右の欄・別ウィンドウで開いたときは開いたチャット、ツールパネルではいま見ているチャット）があれば、見出しのボタン・本文の右クリックで、
 * ノート全体（選んでいれば、その部分の引用）をそのチャットの入力欄に追加する（ノート全体は押した時点の写しのチップ）。本文で文を選ぶと、上のボタン（足す先のチャット・ノートのチャット。チャットを見ていないときはノートのチャットだけ）ですぐ引用を足せる。
 * ノートのチャットの欄を閉じている間は、下にこのノートを AI に直してもらう入力欄（NoteQuickChat）を出す（隠すこともできる。storage.settings.quickChatHidden）。
 * AI に見せないノート（area が ai_hidden）は、AI に渡す操作（ノートのチャット・下の入力欄・チャットに足す・引用・利用者が見ているものの選んだ文・issue にする）を出さない。
 * 隠しファイルも、ノートのチャット・下の入力欄・チャットに足す・引用を出さない（noteSharesWithAi）。
 * 文字のファイル（viewer が text）は表示の切り替えを出さず、いつも元の文字のまま書く。CSV・TSV（csv）は表 / 元の文字を切り替え（表は書けず、元の文字で書いて ⌘S）、
 * 表に戻すと書きかけから表を作り直す。draw.io の図（drawio）も図 / 元の文字で、図はふだん見るだけ（DrawioEditor）。見出しの「図を編集」を押したときだけ
 * 編集画面で直す（直すと未保存、⌘S で保存。編集をやめても書きかけは残る。編集画面かはノートごとに覚えず、開き直すと見るだけ）。
 * ほかで変わって読み直したら、本文も図も作り直さずに中身を差し替える（本文は読んでいた位置を保つ）。図で見ている間は元の文字の部品を外し、元の文字に戻したら書きかけから作り直す（直した図を元の文字に写すため）。
 * ノートでないファイルの見出しには「Finder で表示」「既定のアプリで開く」も置く。
 * 隠しファイルは見るだけ（書けない部品・題名・「見るだけ」の印。⌘S・書きかけを残す・離れる前の確かめもない）。文字として読めないファイルは枠（NoteFileView）の中の案内にする
 */
function NoteDocumentView({ projectId, area, path, dir, onRenamed, onOpenNote, attachTo = null, onOpenInToolPanel, viewer }: NoteViewProps & { viewer: NoteTextViewer }) {
  const hiddenFile = isHiddenNotePath(path);
  const doc = useNoteDocument(projectId, area, path, hiddenFile);
  const aiHidden = area === "ai_hidden";
  // 編集の部品を外から動かす API（右クリックのメニュー）
  const editor = useRef<NoteEditorHandle | null>(null);
  // 登録先（会議の録音）が足すもの: 録音中などに書かせない・後からの書き込みを開いている編集に当てる。音声の時刻のリンクの再生のバーも
  const extras = useNoteExtras({ projectId, area, path, editor, doc });
  useNoteReload(doc, editor);
  const readOnly = hiddenFile || extras.lock !== null;
  const pageHandle = useRef<HtmlNotePageHandle | null>(null);
  // ノートのチャット（読めたノートで、AI に見せないノート・隠しファイルでないとき。読めないファイルは下で枠に替える）。送る前に書きかけの本文を保存する（AI はファイルを読むので）
  const chat = useNoteChat({ shown: doc.initial !== null && noteSharesWithAi(area, path), save: () => doc.save() });
  // 足す先のチャット（開いたチャット・ノートのチャット）。本文の右クリック・本文で選んだときの上のボタン・見出しの「…に追加」のボタンから
  const viewingChatId = useViewingChat();
  const file = `${dir}/${path}`;
  const targets = useNoteChatTargets({ projectId, area, file, path, attachTo, viewingChatId, save: doc.save, noteChat: chat.handle, openNoteChat: () => chat.layout.setChatOpen(true) });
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
  // リンクの開き方（Markdown のノートのリンクのポップオーバー・⌘ ＋クリックと、HTML のノートのページでノートのフォルダの中へのリンクを押したとき）
  const links = useNoteLinkOpener({ projectId, area, path, dir, onOpenNote, onPlay: extras.play });
  const openLink = links.openInNotes;
  const [noteView, setNoteView] = useSetting(storage.settings.view);
  const [csvView, setCsvView] = useSetting(storage.settings.csvView);
  const [drawioView, setDrawioView] = useSetting(storage.settings.drawioView);
  const noteKind = noteKindOf(path);
  // 編集の部品の種類（文字のファイルと CSV・draw.io の図の元の文字は、Markdown の飾りも言語もない text）
  const kind = viewer === "document" ? noteKind : "text";
  const [view, setView] = viewer === "csv" ? [csvView, setCsvView] : viewer === "drawio" ? [drawioView, setDrawioView] : [noteView, setNoteView];
  // HTML のノートをページ・CSV を表・draw.io を図で見ているか（中身は、いま書いてあるもの。表示を切り替えた・読み直したときに描き直す）
  const page = kind === "html" && view === "preview";
  const table = viewer === "csv" && view === "preview";
  const diagram = viewer === "drawio" && view === "preview";
  // draw.io の図を編集画面で開いているノート（ほかのノートへ移ったら見るだけに戻る）
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const editing = diagram && !readOnly && editingPath === path;
  const unreadable = doc.file && (doc.file.binary || doc.file.truncated);
  // 選んでいる文（利用者が見ているものの知らせが読む。AI の get_user_view。AI に見せないノートは渡さない）
  useEffect(() => (aiHidden ? undefined : registerNoteSelection(projectId, path, () => editor.current?.selectedText() ?? "")), [projectId, path, aiHidden]);
  // 見るだけのファイルは何も保存しない（⌘S も効かせない）
  const save = readOnly ? () => {} : saveNow;
  // 見出しが狭くて入らないときは、操作を段階ごとに「…」へ移す（出すボタン・保存の様子が変わったら測り直す）
  const viewKind = viewer === "text" ? null : viewer === "document" ? noteKind : viewer;
  const drawioEdit = diagram && !readOnly && doc.initial !== null ? { editing, set: (on: boolean) => setEditingPath(on ? path : null) } : null;
  const mainTarget = doc.initial !== null ? targets.main : null;
  const addToChat = mainTarget && { label: `${mainTarget.name}に追加`, title: addToChatTitle(mainTarget), run: () => mainTarget.add("", null) };
  const { Banner } = noteAddonImpl();
  const askChat = chat.shown
    ? (text: string) => {
        chat.layout.setChatOpen(true);
        chat.handle.current?.add(text);
      }
    : null;
  const { ref: headRef, ...headFit } = useNoteHeadFit([doc.status, titleChanged, viewKind, drawioEdit !== null, editing, addToChat !== null, chat.shown, readOnly].join("|"));
  // 文字として読めない種類（zip など）・大きすぎる文字のファイルは、画像などと同じ枠の中の案内にする（編集の見出しを出さない）
  if (doc.file && unreadable) {
    return <NoteFileView viewer={doc.file.binary ? "binary" : "tooLarge"} projectId={projectId} area={area} path={path} dir={dir} onRenamed={onRenamed} onOpenInToolPanel={onOpenInToolPanel} />;
  }

  return (
    <div
      ref={viewRef}
      className="note-view"
      style={chat.shown ? chat.layout.findStyle : undefined}
    >
      {find}
      <header ref={headRef} className={cx("note-head bar", headFit.className)}>
        <NoteTitleField path={path} title={title} savedTitle={savedTitle} onTitle={setTitle} onSave={save} editMenu={editMenu} readOnly={readOnly} />
        {readOnly ? <NoteReadOnlyTag tip={hiddenFile ? undefined : (extras.lock ?? undefined)} /> : <NoteSaveState status={doc.status} titleChanged={titleChanged} shown={doc.initial !== null} savable={doc.initial !== null} onSave={saveNow} />}
        {!headFit.moveAll && viewKind && <NoteViewToggle kind={viewKind} value={view} onChange={setView} />}
        {!headFit.moveAll && drawioEdit && <DrawioEditToggle editing={drawioEdit.editing} onChange={drawioEdit.set} />}
        {!headFit.moveAll && addToChat && <IconButton icon={AddToChat} label={addToChat.label} title={addToChat.title} onClick={addToChat.run} />}
        <NoteChatHeadToggle chat={chat} />
        {!headFit.moveOutside && viewer !== "document" && <NoteOutsideButtons file={file} />}
        {!headFit.moveOutside && onOpenInToolPanel && <IconButton icon={StickyNote} label="ツールパネルのノートで開く" title="このノートをツールパネルのノートで開きます" onClick={onOpenInToolPanel} />}
        {headFit.moveOutside && (
          <NoteHeadMore
            outside={viewer !== "document" ? { file, quickLook: false } : null}
            onOpenInToolPanel={onOpenInToolPanel}
            view={viewKind && { kind: viewKind, value: view, onChange: setView }}
            drawioEdit={drawioEdit}
            addToChat={addToChat}
            moveAll={headFit.moveAll}
          />
        )}
        {/* 右の欄のタブのときだけ、右端に「別ウィンドウで開く」 */}
        <PopOutTabButton />
      </header>
      <Banner projectId={projectId} area={area} path={path} askChat={askChat} play={(audio, ms) => extras.play({ audio, ms })} />
      {extras.playing && (
        <NoteAudioBar play={extras.playing} url={noteFileUrl(location.origin, projectId, area, "raw", extras.playing.audio)} onTime={extras.onTime} onEnded={extras.onEnded} onClose={extras.stop} />
      )}
      {doc.status === "conflict" && (
        <DocumentConflictNotice onReload={() => void doc.reload()} onOverwrite={() => void doc.save({ force: true })}>
          開いたあとで、ほかでこのノートが変わりました（チャットからの追記・ほかのアプリなど）。
        </DocumentConflictNotice>
      )}
      {(doc.saveError || doc.draftLost) && <ErrorText message={doc.saveError ?? doc.draftLost ?? ""} className="note-message" />}
      <NoteChatBody chat={chat} projectId={projectId} path={path} sendWait={extras.sendWait}>
        {doc.goneDirty ? (
          // 捨てたら trashedNoteTabs.ts がタブを閉じる
          <DocumentGoneNotice text={() => doc.text() ?? ""} onDiscard={() => discardLeave(listLeave((e) => e.key === noteDocKey(projectId, area, path)))}>
            このノートはゴミ箱に入ったか、消されました。書きかけは保存できません。
          </DocumentGoneNotice>
        ) : doc.loadError ? (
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
            {diagram && (
              <Suspense fallback={<p className="muted small note-message">図の準備中…</p>}>
                <DrawioEditor
                  key={path}
                  source={() => doc.text() ?? doc.initial ?? ""}
                  revision={doc.revision}
                  editing={editing}
                  title={baseName(path)}
                  dirty={doc.dirty}
                  onChange={doc.setText}
                  onSave={save}
                />
              </Suspense>
            )}
            {/* 画像の描き方（ノートのフォルダの中はそのまま・外の画像は押して許可したホストだけ。許可はノートごと） */}
            {/* 外の画像の許可はふつうのノートのパスで覚えるので、AI に見せないノートでは外の画像を読まない（同じパスのふつうのノートの許可を使わない） */}
            <NoteImagesProvider projectId={projectId} path={path} localUrl={links.imageUrl} remote={!aiHidden}>
              <Suspense fallback={<p className="muted small note-message">編集の準備中…</p>}>
                {!diagram && (
                  <NoteEditor
                    // ほかで変わって読み直したときは作り直さない（useNoteReload）。書かせない間（会議の録音中）が変わったら作り直す（見るだけかは作るときだけ読む）。作り直す・遅れて作るときは、
                    // 書き始めの中身でなくいまの中身から（その間に後からの書き込みを当てていても、古い中身に戻さない）
                    key={`${projectId}:${area}:${path}:${doc.rebuilt}:${readOnly ? "view" : "edit"}`}
                    imageActions={viewer === "document" && !readOnly ? noteImageActions(projectId, area, path, noteKind) : undefined}
                    initialValue={doc.text() ?? doc.initial}
                    kind={kind}
                    preview={view === "preview"}
                    hidden={page || table}
                    readOnly={readOnly}
                    onChange={doc.setText}
                    onSave={save}
                    handleRef={editor}
                    onContextMenu={editMenu.openEditor}
                    onReady={revealSoon}
                    linkOpener={links.opener}
                  />
                )}
              </Suspense>
            </NoteImagesProvider>
            {editMenu.element}
            {targets.chats.length > 0 && <NoteSelectionAttach targets={targets} file={file} editor={editor} page={page ? pageHandle : null} />}
          </>
        )}
      </NoteChatBody>
    </div>
  );
}
