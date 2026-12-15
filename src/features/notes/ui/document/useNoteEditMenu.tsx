import { Fragment, type MutableRefObject, type ReactNode } from "react";
import { ClipboardItems } from "@/foundation/ui/kit/ClipboardItems";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { IssueFromTextItem } from "@/features/github/ui";
import type { NoteLines } from "./noteAttachment";
import type { EditorMenuGroup, NoteEditorHandle } from "./NoteEditor";
import type { OpenCell } from "./tableState";
import { canOpenExternal, openExternal } from "@/foundation/ui/external/native";

/**
 * 開いたときの様子: text = 選んでいた文、lines = 選んでいた行（本文の編集の部品のときだけ。ほかは null）、insert = 書ける所なら選んでいた範囲を置き換える関数（null なら書けない。
 * HTML のノートのページの表示は書けないので、切り取り・貼り付けを出さない）、copyAll = 何も選んでいないときにコピーする文（題名の欄は題名の全体）
 */
interface NoteMenuSource {
  /** 編集の部品が足す項目（表のセルなら表の操作・本文なら「表を入れる」） */
  editorItems?: EditorMenuGroup[];
  text: string;
  lines?: NoteLines | null;
  insert: ((text: string) => void) | null;
  pasteFromClipboard?: () => void;
  copyAll?: string;
}

/**
 * ノートを足す先のチャット（開いたチャット・ノートのチャット）。add: 選んでいれば、その部分の引用を足し、なければノート全体の写しをチップで足す /
 * addQuote: 作った引用（ファイルのフルパスと行番号付き）をそのまま足す（本文で選んだときの上のボタン）/ addPath: ノートのパスを足す
 */
export interface NoteChatTarget {
  /** 見出し・ボタンに出す呼び名（開いたチャットは名前。「機能開発」など。ツールパネルのときは「いま見ているチャット」） */
  name: string;
  /** 乗せたときの説明に出すチャットの名前（なければ name） */
  titleName?: string;
  add: (selection: string, lines: NoteLines | null) => void;
  addQuote: (quote: string) => void;
  addPath: () => void;
}

/** 選んだ文の引用を入れた新しいチャットを開く関数（start: 選んだ文と行から引用を作る / startQuote: 作った引用をそのまま入れる） */
export interface NoteNewChat {
  start: (selection: string, lines: NoteLines | null) => void;
  startQuote: (quote: string) => void;
}

/**
 * ノートから足す先（main = 開いたチャット。あるときだけ）・並べる順の足す先（chats = 開いたチャット → ノートのチャット）と、新しいチャットで始める関数
 * （AI に見せないノートは chats が空で newChat が null = チャットに足す項目を出さない）
 */
export interface NoteChatTargets {
  main?: NoteChatTarget;
  chats: NoteChatTarget[];
  newChat: NoteNewChat | null;
}

/**
 * ノートの本文の右クリックのメニュー。足すもので組に分け、それぞれの組に足す先を並べる:
 * 「選択部分をチャットに追加」（選んでいるときだけ。組のいちばん下に「新しいチャットで始める」= 選んだ文の引用を入れた新しいチャットを開く）/「ノートすべてをチャットに追加」（ノート全体の写しのチップ）/「パスをチャットに追加」（ノートのファイルのフルパス）。
 * 足す先は、開いたチャット（main を渡したとき。「「機能開発」に追加」。チャットの右の欄・別ウィンドウのノート）とノートのチャット（「ノートのチャットに追加」）。送るのは自分で。
 * その下に「クリップボード」の組（ClipboardItems: 切り取り・コピー・パスを含めてコピー・パスをコピー・貼り付け。file = ノートのファイルのフルパス）と、
 * 「issue にする」（選んだ文、なければノート全体を本文にした GitHub の新しい issue。issue を渡したとき）、いちばん下に「Finder で表示」（Mac のアプリのとき）。
 * 文を選んだだけではチャットに足さない（右クリックで選んだときだけ）。
 * HTML のノートのページの表示からは、選んだ文を渡して開く（チャットに足す項目と、切り取り・貼り付けのないクリップボードの組）。
 * 見出しの題名の欄からも同じメニューを開く（openFor。切り取り・貼り付けは題名の欄に効き、何も選んでいなければコピーは題名の全体。パスを含めてコピーは選んだ文だけ）
 */
export function useNoteEditMenu(
  editor: MutableRefObject<NoteEditorHandle | null>,
  targets: NoteChatTargets,
  file: string,
  /** 「issue にする」（選んでいなければノート全体を本文に。projectId はノートのプロジェクト、body はいまの本文（書きかけも）） */
  issue?: { projectId: number; body: () => string },
): {
  open: (at: { x: number; y: number }, pageSelection?: string) => void;
  openEditor: (at: { x: number; y: number }, target: OpenCell | null) => void;
  openFor: (at: { x: number; y: number }, source: NoteMenuSource) => void;
  element: ReactNode;
} {
  const menu = useContextMenu<NoteMenuSource>();
  const shown = menu.menu;
  const selected = shown?.value.text ?? "";
  const insert = shown?.value.insert ?? null;
  const copyText = selected || shown?.value.copyAll || "";
  // 足すものの組（選択部分は選んでいるときだけ）
  const groups: { key: string; label: string; title: (name: string) => string; run: (target: NoteChatTarget) => void }[] = targets.chats.length === 0 ? [] : [
    ...(selected.trim()
      ? [
          {
            key: "selection",
            label: "選択部分をチャットに追加",
            title: (name: string) => `選択部分を、ファイルのパスと行番号付きの引用にして、${name}の入力欄に足します`,
            run: (target: NoteChatTarget) => target.add(selected, shown?.value.lines ?? null),
          },
        ]
      : []),
    {
      key: "all",
      label: "ノートすべてをチャットに追加",
      title: (name) => `このノート全体の押した時点の中身を、${name}の入力欄にチップで足します`,
      run: (target) => target.add("", null),
    },
    { key: "path", label: "パスをチャットに追加", title: (name) => `このノートのファイルのフルパスを、${name}の入力欄に足します`, run: (target) => target.addPath() },
  ];
  // 引用する文やセルの貼り付け先はメニューが開いた時点で覚える。
  const openEditor = (at: { x: number; y: number }, target: OpenCell | null) => {
    const current = editor.current;
    menu.openAt(at, {
      pasteFromClipboard: current?.prepareClipboardPaste?.(target),
      editorItems: current?.contextItems(target) ?? [],
      text: current?.selectedText() ?? "",
      lines: current?.selectedLines() ?? null,
      insert: current?.insert ?? null,
    });
  };
  return {
    open: (at, pageSelection) => pageSelection === undefined ? openEditor(at, null) : menu.openAt(at, { text: pageSelection, insert: null }),
    openEditor,
    openFor: (at, source) => menu.openAt(at, source),
    element: shown && (
      <PopupMenu at={shown.at} label="ノートの本文の操作" onClose={menu.close}>
        <EditorItems groups={shown.value.editorItems} place="top" />
        {groups.map((group) => (
          <Fragment key={group.key}>
            <div className="menu-label">{group.label}</div>
            {targets.chats.map((target) => (
              <MenuItem key={target.name} title={group.title(target.titleName ?? target.name)} onSelect={() => group.run(target)}>
                {target.name}に追加
              </MenuItem>
            ))}
            {group.key === "selection" && targets.newChat && (
              <MenuItem title="選択部分を、ファイルのパスと行番号付きの引用にして、新しいチャットの入力欄に入れて開きます（送るのは自分で）" onSelect={() => targets.newChat?.start(selected, shown?.value.lines ?? null)}>
                新しいチャットで始める
              </MenuItem>
            )}
            <div className="menu-separator" role="separator" />
          </Fragment>
        ))}
        <ClipboardItems
          text={copyText}
          selection={selected}
          path={file}
          lines={shown.value.lines ?? null}
          onCut={insert ? () => insert("") : undefined}
          onPaste={insert ?? undefined}
          pasteFromClipboard={shown.value.pasteFromClipboard}
        />
        <EditorItems groups={shown.value.editorItems} place="bottom" />
        {issue && (
          <>
            <div className="menu-separator" role="separator" />
            <IssueFromTextItem projectId={issue.projectId} body={() => (selected.trim() ? selected : issue.body())} />
          </>
        )}
        {/* Finder で表示（ノートのタブでは一覧の右クリックにもある） */}
        {canOpenExternal() && (
          <>
            <div className="menu-separator" role="separator" />
            <MenuItem onSelect={() => void openExternal({ kind: "reveal", path: file })}>Finder で表示</MenuItem>
          </>
        )}
      </PopupMenu>
    ),
  };
}

/** 編集の部品が足す項目の組（place の組だけ。top は後ろに、bottom は前に区切りの線） */
function EditorItems({ groups = [], place }: { groups?: EditorMenuGroup[]; place: EditorMenuGroup["place"] }) {
  return groups
    .filter((g) => g.place === place)
    .map((group) => (
      <Fragment key={group.label}>
        {place === "bottom" && <div className="menu-separator" role="separator" />}
        <div className="menu-label">{group.label}</div>
        {group.items.map((item) => (
          <MenuItem key={item.label} onSelect={item.run}>
            {item.label}
          </MenuItem>
        ))}
        {place === "top" && <div className="menu-separator" role="separator" />}
      </Fragment>
    ));
}
