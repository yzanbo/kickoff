// チャット欄で前に送った発言を呼び出す決まり（純粋な関数。usePromptHistory が押したキーから向きを決めて渡す。呼び出す文の一覧は会話の指示の一覧の recalls）

export interface HistoryInput {
  /** older = 古い方へ（前に送った発言を呼び出すキー composer.recallOlder。既定 ↑）/ newer = 新しい方へ（composer.recallNewer。既定 ↓） */
  direction: "older" | "newer";
  /** 前に送った発言（新しい順） */
  prompts: string[];
  /** いま出している発言の位置（-1 = 呼び出していない） */
  index: number;
  /** 入力欄の文 */
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

export interface HistoryMove {
  index: number;
  text: string;
  /** 入れたあとのキャレットの位置 */
  caret: number;
}

/**
 * 履歴を動かすなら、次の状態を返す（普通のカーソル移動に任せるなら null）。
 * 使えるのは、入力欄が空のときと、呼び出した文を書き換えずに出している間だけ。
 * 複数行の文では、古い方へはキャレットが 1 行目にあるとき、新しい方へは最後の行にあるときだけ履歴に使う（既定の ↑↓ のカーソル移動を奪わない）
 */
export function historyMove({ direction, prompts, index, text, selectionStart, selectionEnd }: HistoryInput): HistoryMove | null {
  // 書き換えていない呼び出し中の文か、空の入力欄でなければ使わない
  const current = index >= 0 && prompts[index] === text ? index : text === "" ? -1 : null;
  if (current === null || selectionStart !== selectionEnd) return null;
  const caret = selectionStart;
  if (direction === "older") {
    if (text.slice(0, caret).includes("\n")) return null;
    const next = current + 1;
    if (next >= prompts.length) return null;
    const recalled = prompts[next];
    // 続けて古い方へ動けるよう、キャレットは 1 行目の終わりに置く（1 行の文なら文の終わり）
    const firstLineEnd = recalled.indexOf("\n");
    return { index: next, text: recalled, caret: firstLineEnd === -1 ? recalled.length : firstLineEnd };
  }
  if (current < 0 || text.slice(caret).includes("\n")) return null;
  const next = current - 1;
  // いちばん新しい発言を越えたら、呼び出す前の空の入力欄に戻す
  const restored = next >= 0 ? prompts[next] : "";
  return { index: next, text: restored, caret: restored.length };
}
