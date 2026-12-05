// キーの書き方（KeyCombo）の読み方・押したかの判定・表示。キーの登録の一覧（commands.ts）と、部品が自分で判定するキー（matchKeyOf）が同じ決まりで読む。
// 判定の決まり: 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘・ほかで Ctrl、ctrl はどこでも Control）・記号のキーは ⇧ を問わない・
// ⌥ つきは文字が変わるので code: のキーの位置で書く
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";

/** キーの書き方: "mod+k"・"mod+shift+s"・"mod+["・"mod+alt+code:KeyT"・"ctrl+`"・"Enter"。mod は Mac で ⌘、ほかで Ctrl。ctrl はどこでも Control。code: はキーの位置で見る */
export type KeyCombo = string;

type Modifier = "mod" | "ctrl" | "shift" | "alt";
const MODIFIERS: readonly Modifier[] = ["mod", "ctrl", "shift", "alt"];

/**
 * キーの書き方を、修飾キーの名前（書いた順・小文字。知らない名前もそのまま）とキー（code: も付けたまま）に分ける。
 * 最後の "+" の後ろがキー（"mod++" のキーは "+"）。ほかのキーの書き方（Monaco のキーなど）に直すときも、この分け方で読む
 */
export function splitCombo(combo: KeyCombo): { mods: string[]; key: string } {
  const at = combo.endsWith("++") ? combo.length - 1 : combo.lastIndexOf("+") + 1;
  return { mods: combo.slice(0, Math.max(0, at - 1)).toLowerCase().split("+").filter(Boolean), key: combo.slice(at) };
}

/** キーの書き方を、書いた順の修飾キー（知らない名前は省く）とキーに分ける（code: のキーは byCode） */
function parseCombo(combo: KeyCombo): { mods: Modifier[]; key: string; byCode: boolean } {
  const { mods: names, key } = splitCombo(combo);
  const mods = names.filter((m): m is Modifier => MODIFIERS.includes(m as Modifier));
  return key.startsWith("code:") ? { mods, key: key.slice(5), byCode: true } : { mods, key, byCode: false };
}

/**
 * ⇧ を問わない記号のキーか: 文字（英字・数字）と Space でない 1 文字。記号は ⇧ で別の文字になる（US の ⇧= が "+"、JIS の ⇧; が "+"）ので、
 * 出た文字で比べれば足り、配列ごとに ⇧ が要るかどうかが違っても同じ書き方（"mod++"）で合う
 */
const isShiftedSymbol = (key: string): boolean => key.length === 1 && !/[\p{L}\p{N}\s]/u.test(key);

/** 押している修飾キー（押したキーの知らせのうち、修飾キーだけ） */
export type HeldModifiers = Pick<KeyInput, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/**
 * 押している ⌘ と ⌃ が、書いた修飾キーとちょうど同じか。Mac は mod（⌘）と ctrl（⌃）を別々に見る（⌃⌘F のように両方書けば両方）。
 * ほかは mod も ctrl も Ctrl で、Windows のキー（metaKey）を押していたら合わない
 */
function holdsCommandKeys(e: HeldModifiers, mods: readonly Modifier[], mac: boolean): boolean {
  const mod = mods.includes("mod");
  const ctrl = mods.includes("ctrl");
  return mac ? e.metaKey === mod && e.ctrlKey === ctrl : !e.metaKey && e.ctrlKey === (mod || ctrl);
}

/**
 * そのキーの書き方を押したか（修飾キーはちょうど書いたものだけ。1 文字のキーは大文字・小文字を区別しない。
 * 記号のキーは、⇧ を書いていなければ ⇧ を問わない（isShiftedSymbol）
 */
export function matchKey(e: KeyInput, combo: KeyCombo, mac = IS_MAC): boolean {
  const { mods, key, byCode } = parseCombo(combo);
  const shift = mods.includes("shift");
  const shiftOk = e.shiftKey === shift || (!shift && !byCode && isShiftedSymbol(key));
  if (!holdsCommandKeys(e, mods, mac) || !shiftOk || e.altKey !== mods.includes("alt")) return false;
  if (byCode) return e.code === key;
  return key.length === 1 ? e.key.toLowerCase() === key.toLowerCase() : e.key === key;
}

/**
 * 押している修飾キーが、そのキーの書き方の修飾キーとちょうど同じか（キーは見ない。修飾キーのない書き方は合わない）。
 * ⌘Enter で使われるボタンを、⌘ を押している間だけ光らせる
 */
export function holdsModifiersOf(held: HeldModifiers, combo: KeyCombo, mac = IS_MAC): boolean {
  const { mods } = parseCombo(combo);
  return mods.length > 0 && holdsCommandKeys(held, mods, mac) && held.shiftKey === mods.includes("shift") && held.altKey === mods.includes("alt");
}

/** 1〜9 をまとめて持つ項目の数字（9 つ） */
const DIGIT_COUNT = 9;
const DIGIT_KEY = /^code:Digit([1-9])$/;

/**
 * 1〜9 をまとめて持つ項目のキー（修飾キーの書き方 ＋ 数字のキーの位置 code:Digit1〜9 の 9 つ。"ctrl" なら ⌃1〜⌃9、"" なら 1〜9）。
 * 位置で見るので、⌥・⇧ で出る文字が変わっても同じ数字で効く
 */
export const digitKeys = (mods: string): KeyCombo[] => Array.from({ length: DIGIT_COUNT }, (_, i) => `${mods ? `${mods}+` : ""}code:Digit${i + 1}`);

/** そのキーの書き方が数字のキー（code:Digit1〜9）なら、何番目か（0 から。ほかは -1） */
export function digitOf(combo: KeyCombo): number {
  const match = DIGIT_KEY.exec(splitCombo(combo).key);
  return match ? Number(match[1]) - 1 : -1;
}

/**
 * 1〜9 をまとめて持つ項目のキーの、修飾キーの組（9 つずつの組ごとに 1 つ。"ctrl"・"mod+alt"、修飾キーなしは ""。キーがなければ空）。
 * 組ごとに同じ修飾キーで数字のキー 1〜9 が順にそろっていなければ null
 */
export function digitModifiersOf(keys: readonly KeyCombo[]): string[] | null {
  if (keys.length % DIGIT_COUNT !== 0) return null;
  const groups: string[] = [];
  for (let start = 0; start < keys.length; start += DIGIT_COUNT) {
    const group = keys.slice(start, start + DIGIT_COUNT);
    const mods = splitCombo(group.at(0) ?? "").mods.join("+");
    if (group.some((combo, n) => splitCombo(combo).mods.join("+") !== mods || digitOf(combo) !== n)) return null;
    groups.push(mods);
  }
  return groups;
}

const MAC_NAMES: Record<Modifier, string> = { mod: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥" };
const OTHER_NAMES: Record<Modifier, string> = { mod: "Ctrl", ctrl: "Ctrl", shift: "Shift", alt: "Alt" };
/**
 * キーの名前の表示。矢印・⌫ は記号、Enter・Esc・Tab・Space は文の中でも読めるよう言葉（「Enter で送る」）。
 * 押すキーでない「クリック」などは、一覧の「クリックと一緒」の行だけが書く
 */
const KEY_NAMES: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Escape: "Esc",
  Backspace: "⌫",
  Delete: "⌦",
  Tab: "Tab",
  " ": "Space",
  Space: "Space",
  Backslash: "\\",
  Backquote: "`",
  Period: ".",
  Slash: "/",
  Comma: ",",
  BracketLeft: "[",
  BracketRight: "]",
  Equal: "=",
  Minus: "-",
  click: "クリック",
  wheel: "ホイール",
  drag: "ドラッグ",
};

/** キーの表示（修飾キーは書いた順。Mac は "⌘⇧S"、ほかは "Ctrl+Shift+S"） */
export function keyLabel(combo: KeyCombo, mac = IS_MAC): string {
  const { mods, key, byCode } = parseCombo(combo);
  const plain = byCode ? key.replace(/^(Key|Digit)/, "") : key;
  const name = KEY_NAMES[plain] ?? (plain.length === 1 ? plain.toUpperCase() : plain);
  return mac ? mods.map((m) => MAC_NAMES[m]).join("") + name : [...mods.map((m) => OTHER_NAMES[m]), name].join("+");
}
