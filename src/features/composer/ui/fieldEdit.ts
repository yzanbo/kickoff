// 文を書く欄の範囲を書き換える（右クリックの切り取り・貼り付けと、要約の置き換えが同じ入れ方を使う）
import { spliceText, type TextRange } from "@shared/composer/spliceText";

/** 見えていて押せる文の欄か（閉じたノートのチャットの欄は、描いたまま inert で置いている。音声モードで隠した欄も見えていない） */
export const isShownField = (el: HTMLElement): boolean => el.offsetParent !== null && !el.closest("[inert]");

/** range を長さ valueLength の文に置き換えたあとの caret の位置（範囲の前はそのまま・後ろは伸び縮みした分ずらす・中は入れた文の後ろ） */
export function caretAfterReplace(caret: number, range: TextRange, valueLength: number): number {
  if (caret <= range.start) return caret;
  if (caret >= range.end) return caret + valueLength - (range.end - range.start);
  return range.start + valueLength;
}

/**
 * 文を書く欄の range を value に置き換える。入力と同じ扱いの execCommand で入れ、⌘Z で戻せるようにする（React の onChange にも届く）。
 * 欄にピントを移せなかったとき（隠れているなど）と execCommand が使えないときは setText で入れる（ほかの欄に誤って入れないため。⌘Z は効かない）。
 * keepCaret なら、利用者が打っていた所のキャレットを、置き換えで伸び縮みした分だけずらして戻す（打ち続けても文字の位置がずれない）
 */
export function replaceInField(el: HTMLTextAreaElement, range: TextRange, value: string, setText: (text: string) => void, { keepCaret = false } = {}): void {
  const caret = keepCaret ? { start: el.selectionStart, end: el.selectionEnd } : null;
  const fallback = () => setText(spliceText(el.value, range, value).text);
  el.focus();
  if (document.activeElement !== el) return fallback();
  el.setSelectionRange(range.start, range.end);
  if (!document.execCommand(value ? "insertText" : "delete", false, value)) fallback();
  if (caret) el.setSelectionRange(caretAfterReplace(caret.start, range, value.length), caretAfterReplace(caret.end, range, value.length));
}
