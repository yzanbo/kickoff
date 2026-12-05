import { entryOf, keyLabelsOf, type KeyEntry } from "./commands";
import { keyLabel, type KeyCombo } from "./keyCombo";

/** id か宣言から、キーの登録の一覧の項目を引く（id の項目がなければ undefined） */
const resolve = (target: string | KeyEntry): KeyEntry | undefined => (typeof target === "string" ? entryOf(target) : target);

/** その項目のキーの表示を、書いた順に全部（⌃1〜⌃9 のように、並びの n 番目を出すとき。なければ空） */
export function useCommandKeyList(target: string | KeyEntry): readonly string[] {
  const entry = resolve(target);
  return entry ? keyLabelsOf(entry) : [];
}

/** その項目のキーの表示（title・aria-keyshortcuts に入れる文字。いちばん初めのキー、all なら全部を「 / 」でつなぐ。なければ null） */
export function useCommandKeys(target: string | KeyEntry, { all = false }: { all?: boolean } = {}): string | null {
  const labels = useCommandKeyList(target);
  if (labels.length === 0) return null;
  return all ? labels.join(" / ") : labels[0];
}

/** 文にキーの表示を「（）」で添える（キーがなければ文だけ。title・薄い文に、利用者が外せるキーを出すとき） */
export const withKey = (text: string, key: string | null): string => (key ? `${text}（${key}）` : text);

/** キーの表示の小さなバッジ（キーの登録の一覧の項目の id か宣言、またはキーの書き方を渡す） */
export function KeyHint(props: { command: string | KeyEntry } | { keys: KeyCombo }) {
  const fromCommand = useCommandKeys("command" in props ? props.command : "");
  const label = "keys" in props ? keyLabel(props.keys) : fromCommand;
  return label === null ? null : <kbd>{label}</kbd>;
}
