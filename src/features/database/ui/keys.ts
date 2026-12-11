// database のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で、SQL の入力欄の CodeMirror は entryBinding で読む）。
// テーブルのデータの保存は文書の保存のキー（documentKeys.save）、「テーブル・列を探す」の候補の選び方は候補の一覧のキー（pickerKeys）、木は木と一覧の物のキー（treeKeys・itemKeys）を読む
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const databaseKeys = {
  /**
   * DB クライアント（ツールパネル・チャットの右の欄・別ウィンドウ・全 DB の右）の中にピントがあり、探せる接続があるとき。
   * ⇧ を押すと文字が変わるので、キーの位置で見る
   */
  find: localKey({ id: "database.find", title: "テーブル・列を探す", keys: "mod+shift+code:KeyO", where: "DB クライアント" }),

  // SQL のタブの入力欄（ピントが入力欄にあるとき）
  /** 選んでいればその範囲の文、なければカーソルのある文（入力欄の上の「流す」と同じ） */
  run: localKey({ id: "database.run", title: "カーソルの文か選んだ範囲を流す", keys: "mod+Enter", where: "SQL の入力欄" }),
  /** 失敗した文で止める（入力欄の上の「すべて流す」と同じ） */
  runAll: localKey({ id: "database.runAll", title: "すべての文を流す", keys: "shift+mod+Enter", where: "SQL の入力欄" }),

  /** テーブルのデータの絞り込みの欄の、WHERE の欄・条件の値の欄で（「絞る」と同じ） */
  applyFilter: localKey({ id: "database.applyFilter", title: "絞り込みを当てる", keys: ["Enter", "mod+Enter"], where: "テーブルの絞り込みの欄", required: true }),

  // 結果の表（テーブルのデータ・SQL の結果）。セルを選んでいて、ピントが表にあるとき（書き直している欄の中は除く）
  /** NULL・空文字は、セルに出した文でなく空でコピーする */
  copyCell: localKey({ id: "database.copyCell", title: "セルの値をコピー", keys: "mod+c", where: "結果の表", typing: false }),
  /** テーブルのデータで、書き換えられるセルのとき（ダブルクリックでも） */
  editCell: localKey({ id: "database.editCell", title: "セルを書き直す", keys: ["Enter", "F2"], where: "結果の表", typing: false }),
  /** 表の端では動かない */
  cellUp: localKey({ id: "database.cellUp", title: "上のセルへ", keys: "ArrowUp", where: "結果の表", typing: false }),
  /** 表の端では動かない */
  cellDown: localKey({ id: "database.cellDown", title: "下のセルへ", keys: "ArrowDown", where: "結果の表", typing: false }),
  /** 表の端では動かない */
  cellLeft: localKey({ id: "database.cellLeft", title: "左のセルへ", keys: "ArrowLeft", where: "結果の表", typing: false }),
  /** 表の端では動かない */
  cellRight: localKey({ id: "database.cellRight", title: "右のセルへ", keys: "ArrowRight", where: "結果の表", typing: false }),

  // セルを書き直している欄（テーブルのデータ）
  /** 決めて表にピントを戻す（欄の外を押しても決める） */
  commitCellEdit: localKey({ id: "database.commitCellEdit", title: "セルの書き直しを決める", keys: "Enter", where: "セルの書き直し", required: true }),
  /** 書いた文は捨てる（パネルを閉じるキーには渡さない） */
  cancelCellEdit: localKey({ id: "database.cancelCellEdit", title: "セルの書き直しをやめる", keys: "Escape", where: "セルの書き直し", required: true }),
  /** 欄の既定の動きで、Kickoff は判定しない */
  cellNewline: fixedKey({ id: "database.cellNewline", title: "セルの中で改行", keys: "shift+Enter", where: "セルの書き直し" }),

  /** 結果の表の列の見出しを押すとき（ふつうに押すと、その列だけで並べ替える）。クリックと一緒の操作で、見るだけ */
  addSortByClick: fixedKey({ id: "database.addSortByClick", title: "並べ替えの列に足す", keys: "shift+click", where: "結果の表の見出し" }),
};
