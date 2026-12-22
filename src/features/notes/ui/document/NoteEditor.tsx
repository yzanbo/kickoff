import "./NoteEditor.unlayered.css";
import "./NoteEditorBlocks.unlayered.css";
import "./NoteEditor.css";
import { html } from "@codemirror/lang-html";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useState, type MutableRefObject } from "react";
import type { NoteKind } from "@shared/notes/kinds";
import { useCodeMirror } from "@/foundation/ui/code/useCodeMirror";
import { baseExtensions } from "@/foundation/ui/kit/codemirror/baseExtensions";
import { placesOf } from "@/foundation/ui/commands";
import { notesKeys } from "@/features/notes/ui/keys";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { cx } from "@/foundation/ui/lib/cx";
import { imageInput, readNoteClipboard, receiveImages, type ImageActions } from "./imageInput";
import { previewDecorations } from "./previewDecorations";
import { blockWidgets } from "./blockWidgets";
import { cellEditorOf, prepareCellPaste } from "./cellEditor";
import { codeHighlight } from "./codeHighlight";
import { linkPopover, noteLinkOpenerFacet, type NoteLinkOpener } from "./linkPopover";
import { insertTable, tableMenuItems } from "./tableActions";
import { editorContextMenuFacet, type EditorMenuItem } from "./tableField";
import type { OpenCell } from "./tableState";
import { previewRich } from "./previewRich";
import type { NoteLines } from "./noteAttachment";
import { NOTE_MARKDOWN_EXTENSIONS } from "./noteMarkdown";
import { createWidgetPortals, WidgetPortalOutlet, widgetPortalsFacet } from "./widgetPortals";
import { externalEdit, isReload, markPlayingLine, playingLine, replaceInPlace, replaceQuietly } from "./noteExternal";

/** 外から編集の部品を動かす API（右クリックのメニュー。選んだ文を読む・選んだ所に入れる） */
export interface NoteEditorHandle {
  /** 選んでいる文（何も選んでいなければ空） */
  selectedText: () => string;
  /** 選んでいる行（何も選んでいなければ null） */
  selectedLines: () => NoteLines | null;
  /** 選んでいる範囲の画面の位置（本文にピントがあって選んでいるときだけ。上に「チャットに追加」を出す） */
  selectionRect: () => { left: number; top: number; width: number } | null;
  /** 選んでいる所を text に置き換える（選んでいなければカーソルの位置に入れる。⌘Z で戻せる）。見るだけの部品では null */
  insert: ((text: string) => void) | null;
  prepareClipboardPaste?: (target: OpenCell | null) => () => void;
  /** その行（1 から）を選んで真ん中に見せる（⌘K の「ノート内の文言」から開いたとき。行が足りなければ最後の行） */
  revealLine: (line: number) => void;
  /** 右クリックした所の項目（表のセルなら表の操作、Markdown の本文なら「表を入れる」）。メニューを開くときに 1 回読む */
  contextItems: (target: OpenCell | null) => EditorMenuGroup[];
  /** 中身を外からの書き換え（後からの書き込み）に置き換える（⌘Z の履歴に入れない。見るだけの部品にも当てる） */
  replaceQuietly: (next: string) => void;
  /** ほかで変わったファイルの中身にする（読んでいた位置とカーソルを保つ。⌘Z の履歴に入れず、onChange も呼ばない。見るだけの部品にも当てる） */
  replaceInPlace: (next: string) => void;
  /** 再生している発言の行（1 から。null は印を外す）に印を付け、follow ならその行まで送る（本文にピントがある間は送らない） */
  markPlaying: (line: number | null, follow: boolean) => void;
}

/** 編集の部品が右クリックのメニューに足す項目の組 */
export interface EditorMenuGroup {
  /** top: メニューの先頭（右クリックした物の操作）/ bottom: クリップボードの組の後ろ */
  place: "top" | "bottom";
  label: string;
  items: EditorMenuItem[];
}

/** 編集の部品の種類（ノートの Markdown・HTML と、飾りも言語もない文字のファイル text） */
type NoteEditorKind = NoteKind | "text";

interface Props {
  /** 書き始めの中身（作ったときだけ読む。ほかで変わって読み直したときは replaceInPlace、書きかけを捨てるときは key を変えて作り直す） */
  initialValue: string;
  /** ノートの種類（Markdown か HTML か文字のファイルか。言語の色分けと Enter の続け方。作ったときだけ読む） */
  kind: NoteEditorKind;
  /** Markdown 表示（Obsidian のライブプレビューと同じ）か、そのまま表示か（Markdown のノートだけ）。切り替えても書いたもの・元に戻す履歴はそのまま */
  preview: boolean;
  /** 隠す（HTML のノートをページ・CSV を表で見ている間。作り直さずに置いて、書いたもの・元に戻す履歴を残す） */
  hidden?: boolean;
  /** 見るだけ（隠しファイル。選ぶ・コピー・⌘F だけ。作ったときだけ読む） */
  readOnly?: boolean;
  imageActions?: ImageActions;
  onChange: (text: string) => void;
  /** ⌘S */
  onSave: () => void;
  /** 外から動かす API を入れる入れ物 */
  handleRef?: MutableRefObject<NoteEditorHandle | null>;
  /** 本文の右クリック（画面の位置。ノートの右クリックのメニューを開く） */
  onContextMenu?: (at: { x: number; y: number }, target: OpenCell | null) => void;
  /** 作り終えた（外から動かす API が使えるようになった。頼まれていた行へ移るのに使う） */
  onReady?: () => void;
  /** リンクの行き先の説明と開き方（Markdown 表示のリンクのポップオーバー・⌘ ＋クリック） */
  linkOpener?: NoteLinkOpener;
}

/** 言語ごとの拡張（文字のファイルは言語なし。Enter はそのまま改行し、字下げだけ続ける） */
function languageExtensions(kind: NoteEditorKind) {
  if (kind === "html") return [html(), syntaxHighlighting(htmlHighlight)];
  return kind === "markdown" ? markdown({ base: markdownLanguage, extensions: NOTE_MARKDOWN_EXTENSIONS }) : [];
}

/** 部品の名前（読み上げ） */
const EDITOR_LABELS: Record<NoteEditorKind, string> = { markdown: "ノート", html: "ノート（HTML のソース）", text: "ファイル" };

/**
 * 見るだけの部品: 打つ・貼る・切り取るを止め（readOnly）、表のセル・チェックボックスなど部品の中からの書き換えも通さない
 * （readOnly は利用者の入力だけを止めるため）。外からの書き換え（会議の録音中の後からの書き込み）だけは通す。選ぶ・コピー・⌘F はできる
 */
const readOnlyExtensions = [EditorState.readOnly.of(true), EditorState.transactionFilter.of((tr) => (tr.docChanged && !tr.annotation(externalEdit) ? [] : tr))];

/** HTML のソースの色分け（アプリの色の変数で、ダークでもライトでも読める色に。Markdown のノートには付けない） */
const htmlHighlight = HighlightStyle.define([
  { tag: [tags.tagName, tags.angleBracket], color: "var(--info)" },
  { tag: tags.attributeName, color: "var(--warn)" },
  { tag: [tags.attributeValue, tags.string], color: "var(--ok)" },
  { tag: [tags.propertyName, tags.keyword], color: "var(--accent-text)" },
  { tag: [tags.number, tags.unit, tags.color], color: "var(--warn)" },
  { tag: tags.comment, color: "var(--muted)", fontStyle: "italic" },
  { tag: tags.documentMeta, color: "var(--muted)" },
]);

/** 本文の中で効く、その場所だけのキーの場所（本文・中の表のセル。保存のキーもこの場所で効く）。ほかの CodeMirror の既定のキーより、どこでも効くキーを先にする */
const NOTE_KEY_PLACES = [...new Set([notesKeys.intoTableBelow, notesKeys.tableNextCell].flatMap(placesOf))];

/**
 * ノートの編集（CodeMirror 6）。文字のファイル（text。CSV の元の文字も）は飾り・言語なしでそのまま書く。HTML のノートは HTML のソースをそのまま書く（色分けと、タグを閉じる補助。ページの見た目は NoteView が別に描く）。
 * Markdown のノートの Markdown 表示は、カーソルのある行だけ記号を見せ、ほかの行は見出し・太字・リストなどを整えて見せる
 * （previewDecorations。ファイルの中身は書いたとおり）。そのまま表示は記号もそのまま。どちらも書けて、⌘S で保存する。
 * 太字・取り消し線は返答の表示と同じ日本語向けの決まりで読む（cjkEmphasis.ts）。行を折り返し、Enter でリスト・引用を続ける（lang-markdown の決まり）。大きいので、ノートを開いたときに初めて読み込む（default export）
 * 右クリックは自前のメニュー（onContextMenu。チャットに追加・コピーなど）。
 */
export default function NoteEditor({ initialValue, kind, preview, hidden = false, readOnly = false, imageActions, onChange, onSave, handleRef, onContextMenu, onReady, linkOpener }: Props) {
  // 渡される関数は描くたびに変わるので、いつも最新を呼ぶ
  const handlers = useLatest({ onSave, onContextMenu, linkOpener });
  // 表などを置き換えて描く飾りの中身（React の部品）を、この木から描く関数
  const [portals] = useState(createWidgetPortals);

  const receive = readOnly || kind === "text" || !imageActions ? undefined : receiveImages(imageActions);
  const { host } = useCodeMirror({
    initialValue,
    onChange: (text, update) => {
      if (!isReload(update)) onChange(text);
    },
    // 表示の切り替え（Markdown の表示 / そのまま）は作り直さずに差し替える
    dynamic: preview && kind === "markdown" ? [blockWidgets, previewRich, previewDecorations, codeHighlight, linkPopover] : [],
    dynamicDeps: [preview, kind],
    extensions: () => [
      baseExtensions({ findPlaceholder: kind === "text" ? "このファイルを検索" : "このノートを検索", onSave: () => handlers.current.onSave(), places: NOTE_KEY_PLACES }),
      languageExtensions(kind),
      receive ? imageInput(receive) : [],
      readOnly ? readOnlyExtensions : [],
      EditorView.lineWrapping,
      playingLine,
      widgetPortalsFacet.of(portals),
      // 表のセルの右クリックも、ノートの右クリックのメニューで開く
      editorContextMenuFacet.of((at, target) => handlers.current.onContextMenu?.(at, target)),
      // リンクの開き方はいつも最新の画面のものを使う（ノートの一覧が変われば、行き先があるかも変わる）
      noteLinkOpenerFacet.of({
        describe: (href) => handlers.current.linkOpener?.describe(href) ?? { label: href, problem: null },
        open: (href, text, invert) => handlers.current.linkOpener?.open(href, text, invert),
        menu: (href, text, e) => handlers.current.linkOpener?.menu(href, text, e) ?? false,
        plays: (href) => handlers.current.linkOpener?.plays(href) ?? false,
        play: (href) => handlers.current.linkOpener?.play(href),
      }),
      EditorView.contentAttributes.of({ "aria-label": readOnly ? `${EDITOR_LABELS[kind]}（見るだけ）` : EDITOR_LABELS[kind] }),
      // 右クリックは自前のメニュー（選んだ範囲はそのまま残す）
      EditorView.domEventHandlers({
        contextmenu: (e) => {
          const open = handlers.current.onContextMenu;
          if (!open) return false;
          e.preventDefault();
          open({ x: e.clientX, y: e.clientY }, null);
          return true;
        },
      }),
    ],
    onCreate: (v) => {
      if (!handleRef) return;
      handleRef.current = {
        selectedText: () => {
          const { from, to } = v.state.selection.main;
          return v.state.sliceDoc(from, to);
        },
        selectedLines: () => {
          const { from, to } = v.state.selection.main;
          if (from === to) return null;
          // 次の行の頭で終わる選び方なら、その行は数えない
          return { from: v.state.doc.lineAt(from).number, to: v.state.doc.lineAt(to - 1).number };
        },
        selectionRect: () => {
          // 表のセルの中で選んでいるときは、セルの書く部品の選んだ範囲の位置（本体は表を置き換えているので位置を出せない）
          const cell = cellEditorOf(v);
          const target = cell?.hasFocus ? cell : v;
          const { from, to } = target.state.selection.main;
          if (from === to || !target.hasFocus) return null;
          const start = target.coordsAtPos(from, 1);
          const end = target.coordsAtPos(to, -1);
          if (!start) return null;
          // 1 行の中なら選んだ幅の真ん中、行をまたげば選び始めの上
          return { left: start.left, top: start.top, width: end && end.top === start.top ? end.left - start.left : 0 };
        },
        prepareClipboardPaste: receive ? (target) => target ? prepareCellPaste(v, target) : () => receive(v, readNoteClipboard()) : undefined,
        insert: readOnly
          ? null
          : (text) => {
              v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input.paste" });
              v.focus();
            },
        contextItems: (target) => {
          // 見るだけの部品は表を書き換える項目を出さない
          if (readOnly) return [];
          if (target) return [{ place: "top", label: "表", items: tableMenuItems(v, target) }];
          return kind === "markdown" ? [{ place: "bottom", label: "表", items: [{ label: "表を入れる", run: () => insertTable(v) }] }] : [];
        },
        replaceQuietly: (next) => replaceQuietly(v, next),
        replaceInPlace: (next) => replaceInPlace(v, next),
        markPlaying: (line, follow) => markPlayingLine(v, line, follow),
        revealLine: (line) => {
          const target = v.state.doc.line(Math.min(Math.max(1, line), v.state.doc.lines));
          v.dispatch({ selection: { anchor: target.from, head: target.to }, effects: EditorView.scrollIntoView(target.from, { y: "center" }) });
          v.focus();
        },
      };
      onReady?.();
      return () => {
        handleRef.current = null;
      };
    },
  });

  return (
    <>
      <div ref={host} hidden={hidden} className={cx("md-editor", preview && kind === "markdown" ? "preview" : "source")} />
      <WidgetPortalOutlet portals={portals} />
    </>
  );
}
