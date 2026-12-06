// アプリの CodeMirror のエディタ（baseExtensions）の既定のキーを、名前とキーの書き方の行にする（キーの一覧に載せる側が、節を開いたときに読み込む）。
// CodeMirror は関数に名前を持たせない（ビルドで縮む）ので、パッケージが出す名前（モジュールの書き出しの名前）から引く
import * as commands from "@codemirror/commands";
import * as search from "@codemirror/search";
import type { KeyBinding } from "@codemirror/view";
import type { KeyCombo } from "@/foundation/ui/commands";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { editorKeymap } from "./baseExtensions";

/** CodeMirror のコマンド（書き出しの名前）の日本語の名前。ここにないものは書き出しの名前のまま出す */
const COMMAND_NAMES: Readonly<Record<string, string>> = {
  indentMore: "字下げする",
  indentLess: "字下げを戻す",
  indentSelection: "選んだ行の字下げを整える",
  openSearchPanel: "検索の欄を開く",
  closeSearchPanel: "検索の欄を閉じる",
  findNext: "次の一致へ",
  findPrevious: "前の一致へ",
  selectSelectionMatches: "選んだ文と同じものをすべて選ぶ",
  selectNextOccurrence: "選んだ文と同じ次のものも選ぶ",
  gotoLine: "行へ移動",
  cursorSyntaxLeft: "左の構文の区切りへ",
  selectSyntaxLeft: "左の構文の区切りまで選ぶ",
  cursorSyntaxRight: "右の構文の区切りへ",
  selectSyntaxRight: "右の構文の区切りまで選ぶ",
  moveLineUp: "行を上へ移す",
  moveLineDown: "行を下へ移す",
  copyLineUp: "行を上に複製",
  copyLineDown: "行を下に複製",
  addCursorAbove: "上の行にカーソルを足す",
  addCursorBelow: "下の行にカーソルを足す",
  simplifySelection: "足したカーソル・選択をやめる",
  insertBlankLine: "下に空の行を入れる",
  selectLine: "行を選ぶ",
  selectParentSyntax: "外側の構文まで選ぶ",
  deleteLine: "行を削除",
  cursorMatchingBracket: "対応するかっこへ",
  toggleComment: "コメントにする・戻す",
  toggleBlockComment: "ブロックのコメントにする・戻す",
  toggleTabFocusMode: "Tab でピントを動かすかを切り替える",
  cursorCharLeft: "カーソルを左へ",
  selectCharLeft: "左へ選ぶ",
  cursorCharRight: "カーソルを右へ",
  selectCharRight: "右へ選ぶ",
  cursorGroupLeft: "左の単語の頭へ",
  selectGroupLeft: "左の単語の頭まで選ぶ",
  cursorGroupRight: "右の単語の終わりへ",
  selectGroupRight: "右の単語の終わりまで選ぶ",
  cursorLineBoundaryLeft: "行の左端へ",
  selectLineBoundaryLeft: "行の左端まで選ぶ",
  cursorLineBoundaryRight: "行の右端へ",
  selectLineBoundaryRight: "行の右端まで選ぶ",
  cursorLineUp: "カーソルを上へ",
  selectLineUp: "上へ選ぶ",
  cursorLineDown: "カーソルを下へ",
  selectLineDown: "下へ選ぶ",
  cursorDocStart: "文書の先頭へ",
  selectDocStart: "文書の先頭まで選ぶ",
  cursorDocEnd: "文書の末尾へ",
  selectDocEnd: "文書の末尾まで選ぶ",
  cursorPageUp: "1 画面上へ",
  selectPageUp: "1 画面上まで選ぶ",
  cursorPageDown: "1 画面下へ",
  selectPageDown: "1 画面下まで選ぶ",
  cursorLineBoundaryBackward: "行の頭へ",
  selectLineBoundaryBackward: "行の頭まで選ぶ",
  cursorLineBoundaryForward: "行の終わりへ",
  selectLineBoundaryForward: "行の終わりまで選ぶ",
  cursorLineStart: "行の先頭へ",
  selectLineStart: "行の先頭まで選ぶ",
  cursorLineEnd: "行の末尾へ",
  selectLineEnd: "行の末尾まで選ぶ",
  insertNewlineAndIndent: "改行して字下げ",
  selectAll: "すべてを選択",
  deleteCharBackward: "左の 1 文字を削除",
  deleteCharForward: "右の 1 文字を削除",
  deleteGroupBackward: "左の単語を削除",
  deleteGroupForward: "右の単語を削除",
  deleteLineBoundaryBackward: "行の頭まで削除",
  deleteLineBoundaryForward: "行の終わりまで削除",
  deleteToLineEnd: "行の末尾まで削除",
  splitLine: "カーソルの後ろに改行を入れる",
  transposeChars: "前後の文字を入れ替える",
  undo: "元に戻す",
  redo: "やり直す",
  undoSelection: "選択を元に戻す",
  redoSelection: "選択をやり直す",
};

/** CodeMirror のキーの名前 → キーの書き方の修飾キー（Mac の決まり: Mod・Cmd・Meta は ⌘、Ctrl は Control。Mac のほかでは Mod が Control） */
const MODIFIERS: Readonly<Record<string, string>> = { Shift: "shift", s: "shift", Alt: "alt", a: "alt", Ctrl: "ctrl", Control: "ctrl", c: "ctrl", Mod: "mod", Cmd: "mod", Meta: "mod", m: "mod" };

/**
 * CodeMirror のキーの書き方（"Shift-Mod-k"・"Cmd-ArrowLeft"・"Ctrl-A"（大文字の英字は ⇧ 付き））を、キーの書き方にする（直せなければ null）。
 * 2 つ続けるキー（空白で区切る）は CodeMirror の既定にないので扱わない
 */
export function comboOfCodeMirrorKey(name: string): KeyCombo | null {
  if (/\s/.test(name)) return null;
  const parts = name.split(/-(?!$)/);
  const raw = parts.pop() ?? "";
  const mods = new Set<string>();
  for (const part of parts) {
    const mod = MODIFIERS[part];
    if (!mod) return null;
    mods.add(mod);
  }
  const upper = /^[A-Z]$/.test(raw);
  if (upper) mods.add("shift");
  const key = upper ? raw.toLowerCase() : raw === "Space" ? " " : raw;
  return [...["ctrl", "alt", "shift", "mod"].filter((m) => mods.has(m)), key].join("+");
}

/** コマンドの関数 → 書き出しの名前 */
const commandNames = (): ReadonlyMap<unknown, string> =>
  new Map([...Object.entries(commands), ...Object.entries(search)].filter(([, value]) => typeof value === "function").map(([name, value]) => [value, name]));

/** キーの 1 つ分が、その OS で使うキーの名前（Mac は mac の指定を先に。どちらもなければ null） */
const keyNameOf = (binding: KeyBinding, mac: boolean): string | null => (mac ? (binding.mac ?? binding.key) : binding.key) ?? null;

/** アプリの CodeMirror のエディタの既定のキーを、コマンドごとの行にする（並びは CodeMirror が見る順。直せないキーは省く） */
export function codeMirrorKeyRows(mac = IS_MAC): { id: string; title: string; keys: KeyCombo[] }[] {
  const names = commandNames();
  const keysById = new Map<string, KeyCombo[]>();
  for (const binding of editorKeymap) {
    const name = keyNameOf(binding, mac);
    if (name === null) continue;
    // shift は同じキーに ⇧ を足したときのコマンド（CodeMirror の決まり）
    for (const [run, shift] of [
      [binding.run, false],
      [binding.shift, true],
    ] as const) {
      const id = run ? names.get(run) : undefined;
      const combo = comboOfCodeMirrorKey(shift ? `Shift-${name}` : name);
      if (!id || combo === null) continue;
      const keys = keysById.get(id) ?? [];
      if (!keys.includes(combo)) keys.push(combo);
      keysById.set(id, keys);
    }
  }
  return [...keysById].map(([id, keys]) => ({ id, title: COMMAND_NAMES[id] ?? id, keys }));
}
