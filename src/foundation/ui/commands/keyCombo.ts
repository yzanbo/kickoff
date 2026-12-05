// キーの書き方（KeyCombo）の読み方・押したかの判定・表示。キーの登録の一覧（commands.ts）と、部品が自分で判定するキー（matchKeyOf）が同じ決まりで読む。
// 判定の決まり: Mac は ⌘ だけ（⌃K などは入力欄の編集に残す）・Shift つき・⌥ つきは書いたものだけ（⌥ は文字が変わるので code: のキーの位置で書く）
import { hasAppModifier, IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";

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

/**
 * そのキーの書き方を押したか（修飾キーはちょうど書いたものだけ。1 文字のキーは大文字・小文字を区別しない。
 * 記号のキーは、⇧ を書いていなければ ⇧ を問わない（isShiftedSymbol）
 */
export function matchKey(e: KeyInput, combo: KeyCombo, mac = IS_MAC): boolean {
  const { mods, key, byCode } = parseCombo(combo);
  const held = mods.includes("mod") ? hasAppModifier(e, mac) : mods.includes("ctrl") ? e.ctrlKey && !e.metaKey : !e.metaKey && !e.ctrlKey;
  const shift = mods.includes("shift");
  const shiftOk = e.shiftKey === shift || (!shift && !byCode && isShiftedSymbol(key));
  if (!held || !shiftOk || e.altKey !== mods.includes("alt")) return false;
  if (byCode) return e.code === key;
  return key.length === 1 ? e.key.toLowerCase() === key.toLowerCase() : e.key === key;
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
