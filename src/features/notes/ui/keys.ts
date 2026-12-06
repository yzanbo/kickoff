// notes のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で、表のセル・本文の CodeMirror は entryBinding で読む）。
// 保存は文書の保存のキー（documentKeys.save。本文・表のセル・題名の欄・CSV と Excel の表）、題名の欄で元の題名に戻すのは名前を変えている欄のやめるキー（fieldKeys.cancel）、
// 入力欄の上の「ノート」の行を開くのは、名前を変えられない一覧の物と同じ開くキー・名前を変えるキー（itemKeys.open・itemKeys.rename）を読む。
// 隠しファイルの切り替え（⌘⇧.）はどこでも効くキー（tree/hiddenFiles.ts）
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const notesKeys = {
  /** 開いたノート・ファイルの題名の欄で（本文を保存してから、題名が変わっていれば名前を変える。保存のキー document.save でも同じ） */
  titleSave: localKey({ id: "notes.titleSave", title: "題名の欄で保存", keys: "Enter", where: "ノートの題名", required: true }),

  // Markdown で表示したノートの表（本文から表に入るキーと、開いたセルを書く部品のキー）
  /** 本文で、表のすぐ上の行（折り返していれば最後の見た目の行）にカーソルがあるとき（見出しの行の最初のセルへ。表を飛び越さない） */
  intoTableBelow: localKey({ id: "notes.intoTableBelow", title: "すぐ下の表に入る", keys: "ArrowDown", where: "ノートの本文" }),
  /** 本文で、表のすぐ下の行（折り返していれば最初の見た目の行）にカーソルがあるとき（最後の行の最初のセルへ） */
  intoTableAbove: localKey({ id: "notes.intoTableAbove", title: "すぐ上の表に入る", keys: "ArrowUp", where: "ノートの本文" }),
  /** 表のセルを書いているとき（最後のセルでは行を足して、その最初のセルへ） */
  tableNextCell: localKey({ id: "notes.tableNextCell", title: "表の次のセルへ", keys: "Tab", where: "ノートの表のセル" }),
  /** 表のセルを書いているとき（最初のセルでは動かない） */
  tablePreviousCell: localKey({ id: "notes.tablePreviousCell", title: "表の前のセルへ", keys: "shift+Tab", where: "ノートの表のセル" }),
  /** 表のセルを書いているとき（最後の行では行を足す） */
  tableCellBelow: localKey({ id: "notes.tableCellBelow", title: "表の下のセルへ", keys: "Enter", where: "ノートの表のセル" }),
  /** 表のセルを書いているとき（<br> を入れる） */
  tableLineBreak: localKey({ id: "notes.tableLineBreak", title: "表のセルの中で改行", keys: "shift+Enter", where: "ノートの表のセル" }),
  /** 表のセルを書いているとき（表のすぐ後ろの行へ。表が文の最後なら空の行を足す） */
  tableLeave: localKey({ id: "notes.tableLeave", title: "表の外へ出る", keys: "Escape", where: "ノートの表のセル", required: true }),
  /** 表のセルを書いていて、何も選ばずにセルの頭にいるとき（最初のセルでは、ふつうのカーソルの動き） */
  tableEdgePrevious: localKey({ id: "notes.tableEdgePrevious", title: "表のセルの頭で前のセルへ", keys: "ArrowLeft", where: "ノートの表のセル" }),
  /** 表のセルを書いていて、何も選ばずにセルの終わりにいるとき（最後のセルでは、ふつうのカーソルの動き） */
  tableEdgeNext: localKey({ id: "notes.tableEdgeNext", title: "表のセルの終わりで次のセルへ", keys: "ArrowRight", where: "ノートの表のセル" }),
  /** 表のセルを書いていて、何も選ばずにセルの最初の見た目の行にいるとき（見出しの行では表のすぐ上の行へ出る） */
  tableEdgeUp: localKey({ id: "notes.tableEdgeUp", title: "表のセルの最初の行で上へ", keys: "ArrowUp", where: "ノートの表のセル" }),
  /** 表のセルを書いていて、何も選ばずにセルの最後の見た目の行にいるとき（最後の行では表のすぐ下の行へ出る。表が文の最後なら空の行を足す） */
  tableEdgeDown: localKey({ id: "notes.tableEdgeDown", title: "表のセルの最後の行で下へ", keys: "ArrowDown", where: "ノートの表のセル" }),

  // Excel の表（シート）。カーソルはピントを表に置いたまま動かし、セルを書き換えている間は欄のキー
  /** Excel の表にピントがあるとき（書き換えている欄の中は除く。表の端では動かない） */
  sheetUp: localKey({ id: "notes.sheetUp", title: "Excel の表で上のセルへ", keys: "ArrowUp", where: "Excel の表", typing: false }),
  /** Excel の表にピントがあるとき（書き換えている欄の中は除く。表の端では動かない） */
  sheetDown: localKey({ id: "notes.sheetDown", title: "Excel の表で下のセルへ", keys: "ArrowDown", where: "Excel の表", typing: false }),
  /** Excel の表にピントがあるとき（書き換えている欄の中は除く。表の端では動かない） */
  sheetLeft: localKey({ id: "notes.sheetLeft", title: "Excel の表で左のセルへ", keys: ["ArrowLeft", "shift+Tab"], where: "Excel の表", typing: false }),
  /** Excel の表にピントがあるとき（書き換えている欄の中は除く。表の端では動かない） */
  sheetRight: localKey({ id: "notes.sheetRight", title: "Excel の表で右のセルへ", keys: ["ArrowRight", "Tab"], where: "Excel の表", typing: false }),
  /** Excel の表にピントがあるとき（式のセルと書けない表では、下のセルへ動く） */
  sheetEdit: localKey({ id: "notes.sheetEdit", title: "Excel のセルを書き換える", keys: ["Enter", "F2"], where: "Excel の表", typing: false }),
  /** Excel の書ける表にピントがあり、カーソルのセルが式でないとき */
  sheetClear: localKey({ id: "notes.sheetClear", title: "Excel のセルを空にする", keys: ["Backspace", "Delete"], where: "Excel の表", typing: false }),
  /** Excel のセルを書き換えている欄で（⌥Enter・⇧Enter はセルの中の改行。欄の既定の動きで、Kickoff は判定しない） */
  sheetCommitDown: localKey({ id: "notes.sheetCommitDown", title: "Excel のセルの書き換えを決めて下へ", keys: "Enter", where: "Excel のセルの書き換え", required: true }),
  /** Excel のセルを書き換えている欄で */
  sheetCommitRight: localKey({ id: "notes.sheetCommitRight", title: "Excel のセルの書き換えを決めて右へ", keys: "Tab", where: "Excel のセルの書き換え" }),
  /** Excel のセルを書き換えている欄で */
  sheetCommitLeft: localKey({ id: "notes.sheetCommitLeft", title: "Excel のセルの書き換えを決めて左へ", keys: "shift+Tab", where: "Excel のセルの書き換え" }),
  /** Excel のセルを書き換えている欄で（書いた文は捨てる。パネルを閉じるキーには渡さない） */
  sheetCancelEdit: localKey({ id: "notes.sheetCancelEdit", title: "Excel のセルの書き換えをやめる", keys: "Escape", where: "Excel のセルの書き換え", required: true }),

  // ノートの欄
  /** ノートの欄で、⌘ / Shift ＋クリックで行をいくつか選んでいるとき（ピントが欄の中にあるとき） */
  clearSelection: localKey({ id: "notes.clearSelection", title: "ノートの行を選ぶのをやめる", keys: "Escape", where: "ノートの欄" }),
  /** AI でフォルダを整理のダイアログの、頼みの欄で（⇧Enter は改行。案を作っている間は欄が使えない。案を作ってもダイアログは閉じず、動かすのはボタン） */
  planCreate: localKey({ id: "notes.planCreate", title: "フォルダの整理の案を作る", keys: ["Enter", "mod+Enter"], where: "整理の頼みの欄" }),

  // クリックと一緒の操作（見るだけ）
  /** ノートの本文・表のセルのリンクを押すとき（ふつうに押すと、リンクの小さなポップオーバーを出す。useNoteLinkOpener） */
  openLinkByClick: fixedKey({ id: "notes.openLinkByClick", title: "リンクをすぐ開く", keys: "mod+click", where: "ノートの本文" }),
  /** Finder のファイル・フォルダをノートの欄に落とすとき（ふつうは移す。tree/noteDrag） */
  importCopyByDrag: fixedKey({ id: "notes.importCopyByDrag", title: "Finder から写して入れる", keys: "alt+drag", where: "ノートの欄" }),
};
