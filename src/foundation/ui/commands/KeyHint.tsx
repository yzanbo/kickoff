import { useSyncExternalStore } from "react";
import { currentKeysOf, entryOf, keyLabelsOf, readKeyOverrides, subscribeKeyOverrides, type KeyEntry, type KeyOverrides } from "./commands";
import { keyLabel } from "./keyCombo";
import { ariaKeysOf } from "./keyNotations";

/** id か宣言から、キーの登録の一覧の項目を引く（id の項目がなければ undefined） */
const resolve = (target: string | KeyEntry): KeyEntry | undefined => (typeof target === "string" ? entryOf(target) : target);

/**
 * 利用者が変えたキー（変えたら描き直す。ほかのウィンドウで変えたときも）。描く中でキーの表示・判定を作るときは、
 * これを keyLabelsOf・holdsKeyOf に渡す（描く中で保存を直に読むと、変えても古い表示のまま残る）
 */
export const useKeyOverrides = (): KeyOverrides => useSyncExternalStore(subscribeKeyOverrides, readKeyOverrides, readKeyOverrides);

/** その項目のキーの表示を、書いた順に全部（⌃1〜⌃9 のように、並びの n 番目を出すとき。なければ空） */
export function useCommandKeyList(target: string | KeyEntry): readonly string[] {
  const overrides = useKeyOverrides();
  const entry = resolve(target);
  return entry ? keyLabelsOf(entry, overrides) : [];
}

/** その項目のいまのキー（label は表示、aria は読み上げの aria-keyshortcuts に入れる全部のキーで、押すキーでない操作だけなら null） */
export interface CommandShortcut {
  label: string;
  aria: string | null;
}

/** キーを出す項目（id か宣言。いくつか渡せば、いまキーのある初めの項目） */
export type CommandTarget = string | KeyEntry | readonly (string | KeyEntry)[];

/**
 * その項目のいまのキー（表示はいちばん初めのキー、all なら全部を「 / 」でつなぐ。キーがなければ null）。同じ操作に効くキーが場所で違うとき
 * （チャットの名前を変える: 利用者が付けたどこでも効くキーと、行にピントがあるときの Enter）は、先に出したい項目から並べて渡す
 */
export function useCommandShortcut(target: CommandTarget, { all = false }: { all?: boolean } = {}): CommandShortcut | null {
  const overrides = useKeyOverrides();
  const targets = (Array.isArray(target) ? target : [target]) as readonly (string | KeyEntry)[];
  for (const one of targets) {
    const entry = resolve(one);
    const combos = entry ? currentKeysOf(entry, overrides) : [];
    if (combos.length === 0) continue;
    const labels = combos.map((combo) => keyLabel(combo));
    return { label: all ? labels.join(" / ") : labels[0], aria: ariaKeysOf(combos) };
  }
  return null;
}

/** その項目のキーの表示（title・説明に入れる文字。いちばん初めのキー、all なら全部を「 / 」でつなぐ。なければ null） */
export const useCommandKeys = (target: string | KeyEntry, options: { all?: boolean } = {}): string | null => useCommandShortcut(target, options)?.label ?? null;

/**
 * ボタンに付ける、乗せたときの説明（tip。省けば空）と、その項目のいまのキー（説明の見出しの右に出す data-tip-keys と、読み上げの aria-keyshortcuts）。
 * キーがなければ説明だけ（説明もなければ何も付けない）。押せないボタンは読み上げにキーを出さない（押せない要素はキーを知らせない決まり）
 */
export function useCommandKeyProps(
  target: CommandTarget,
  { tip, disabled = false }: { tip?: string; disabled?: boolean } = {},
): { "data-tip"?: string; "data-tip-keys"?: string; "aria-keyshortcuts"?: string } {
  const shortcut = useCommandShortcut(target);
  if (!shortcut) return tip ? { "data-tip": tip } : {};
  return { "data-tip": tip ?? "", "data-tip-keys": shortcut.label, ...(shortcut.aria && !disabled && { "aria-keyshortcuts": shortcut.aria }) };
}

/** 文にキーの表示を「（）」で添える（キーがなければ文だけ。title・薄い文に、利用者が外せるキーを出すとき） */
export const withKey = (text: string, key: string | null): string => (key ? `${text}（${key}）` : text);

/**
 * 説明・薄い文に添える「キー で〜」の並び（「Enter で保存・Esc でやめる」）。キーのないものは省き、どれもなければ空の文字
 * （withKey に渡すと文だけになるので、外したキーの案内が残らない）
 */
export const keyHints = (hints: readonly (readonly [key: string | null, action: string])[], separator = "・"): string =>
  hints.flatMap(([key, action]) => (key ? [`${key} で${action}`] : [])).join(separator);

/**
 * キーの表示の小さなバッジ（キーの登録の一覧の項目の id か宣言を渡す）。読み上げは、押す要素の aria-keyshortcuts に任せる
 * （バッジの文字を名前に混ぜない）
 */
export function KeyHint({ command }: { command: string | KeyEntry }) {
  const label = useCommandKeys(command);
  return label === null ? null : <kbd aria-hidden>{label}</kbd>;
}
