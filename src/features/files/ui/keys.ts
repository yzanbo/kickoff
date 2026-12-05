// files のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で、ファイルのエディタ（Monaco）は monacoKeys で読む）。
// エディタの保存は文書の保存のキー（documentKeys.save）、行にピントがあるときの名前の変更は一覧の物の名前を変えるキー（itemKeys.rename）を読む。
// 検索の画面へ移る ⌘⇧F（files.codeSearch）は、どこでも効くキー（codeSearchFocus.ts）
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const filesKeys = {
  // ファイルのエディタ（Monaco）に Kickoff が足すキー。Monaco は自分のキー（⌘F の Monaco の検索など）に当たると止めるので、Monaco に登録して先に受ける（codeEditorParts・MonacoFindBar）
  /** ファイルのエディタの中で（どのファイルでも共通で、見出しの「折り返す」と同じ。⌥ を押すと文字が変わるので、キーの位置で見る） */
  toggleWrap: localKey({ id: "files.toggleWrap", title: "ファイルの折り返しを切り替える", keys: "alt+code:KeyZ", where: "ファイルのエディタ" }),
  /** ファイルのエディタの中で（選んでいる 1 行の文を入れて検索の欄を開く。ピントがエディタの外なら、ページの中を探すキー page.find で開く） */
  find: localKey({ id: "files.find", title: "ファイルの中を検索", keys: "mod+f", where: "ファイルのエディタ" }),
  /** ファイルのエディタの中で（置き換えの行も開く。読むだけのファイルでは検索だけ。⌥ を押すと文字が変わるので、キーの位置で見る） */
  findReplace: localKey({ id: "files.findReplace", title: "ファイルの中を置換", keys: "alt+mod+code:KeyF", where: "ファイルのエディタ" }),

  // 「ファイル」の左の一覧
  /** ⌘ / Shift ＋クリックで行をいくつか選んでいるとき（ピントが一覧の中にあるとき） */
  clearSelection: localKey({ id: "files.clearSelection", title: "ファイルの行を選ぶのをやめる", keys: "Escape", where: "ファイルの一覧", typing: false }),

  // 「検索」の画面（VS Code と同じ）
  /** 検索の欄で */
  searchRerun: localKey({ id: "files.searchRerun", title: "ファイル検索をもう一度探す", keys: "Enter", where: "ファイル検索の欄" }),
  /** 検索の欄で（前に探した語へ。たどれなければ、ふつうのカーソルの動き） */
  searchOlder: localKey({ id: "files.searchOlder", title: "ファイル検索の履歴で前の語へ", keys: "ArrowUp", where: "ファイル検索の欄" }),
  /** 検索の欄で（後に探した語へ。たどれなければ、ふつうのカーソルの動き） */
  searchNewer: localKey({ id: "files.searchNewer", title: "ファイル検索の履歴で次の語へ", keys: "ArrowDown", where: "ファイル検索の欄" }),
  /** 置換の欄で、置き換えるものがあるとき（置換の欄の右の「すべて置換」と同じ） */
  searchReplaceAll: localKey({ id: "files.searchReplaceAll", title: "ファイル検索ですべて置換", keys: "mod+Enter", where: "ファイル検索の置換の欄" }),
  /** 検索の結果の行を押すとき（ふつうに押すと、いま開いているタブで開く）。クリックと一緒の操作で、見るだけ */
  openInNewTabByClick: fixedKey({ id: "files.openInNewTabByClick", title: "新しいタブで開く", keys: "mod+click", where: "ファイル検索の結果" }),
};
