// 2 回押すキーの書き方: 修飾キーを 2 回（"shift shift"）と、2 つのキーを続ける（"mod+k mod+s"・2 つ目は修飾キーなしも "mod+k s"）。
// 1 回目と 2 回目を空白 1 つで区切る。Space のキーは "+" のすぐ後ろ（"mod+ "）か単独（" "）で書くので、区切りの空白とは前の文字で分けられる。
// 判定（keySequences.ts）・表示（keyLabel）・比べる（normalizeCombo）・守り（keyRules）が、この分け方で読む
import type { KeyCombo, Modifier } from "./keyCombo";

/** 2 回押せる修飾キー（左右は分けない） */
export const TAP_MODIFIERS: readonly Modifier[] = ["ctrl", "alt", "shift", "mod"];

/** 1 回目と 2 回目の書き方（2 回押すキーでなければ、その書き方 1 つ）。区切りは、"+" の後ろでない空白のうち初めのもの */
export function splitSteps(combo: KeyCombo): readonly KeyCombo[] {
  for (let at = 1; at < combo.length - 1; at += 1) {
    if (combo.charAt(at) === " " && combo.charAt(at - 1) !== "+") return [combo.slice(0, at), combo.slice(at + 1)];
  }
  return [combo];
}

/** 2 回押すキー（修飾キーを 2 回・2 つのキーを続ける）か */
export const isSequence = (combo: KeyCombo): boolean => splitSteps(combo).length > 1;

/** 修飾キーを 2 回押すキーなら、その修飾キー（"shift shift" は "shift"。ほかは null） */
export function doubleTapOf(combo: KeyCombo): Modifier | null {
  const [first, second] = splitSteps(combo);
  return second !== undefined && first === second && TAP_MODIFIERS.includes(first as Modifier) ? (first as Modifier) : null;
}

/** 修飾キーを 2 回押すキーの書き方 */
export const doubleTap = (mod: Modifier): KeyCombo => `${mod} ${mod}`;

/** 2 つのキーを続けるキーの書き方 */
export const keySequence = (first: KeyCombo, second: KeyCombo): KeyCombo => `${first} ${second}`;

/** 2 回押すキーの 1 回目（ふつうのキーはそのキー） */
export const firstStepOf = (combo: KeyCombo): KeyCombo => splitSteps(combo).at(0) ?? combo;
