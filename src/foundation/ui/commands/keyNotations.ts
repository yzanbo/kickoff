// キーの書き方（KeyCombo）を、ほかの書き方に直す: アプリのメニューの項目のキー（Electron の書き方）・押したキーの知らせ（メニューから戻ってきたキーを渡し直す）
import { IS_MAC, type KeyInput } from "@/foundation/ui/lib/keys";
import { FUNCTION_KEY, MAC_ORDER, NAMED_KEYS, ordered, parseCombo, type KeyCombo, type Modifier } from "./keyCombo";

/** Electron のメニューのキーの修飾キーの名前（Mac） */
const ACCELERATOR_MODS: Record<Modifier, string> = { ctrl: "Control", alt: "Alt", shift: "Shift", mod: "Command" };
/** 名前で書くキー → Electron のメニューのキーの名前 */
const ACCELERATOR_KEYS: Record<string, string> = {
  Enter: "Return",
  Escape: "Escape",
  Tab: "Tab",
  Backspace: "Backspace",
  Delete: "Delete",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
  " ": "Space",
  Space: "Space",
  "+": "Plus",
};
/** キーの位置（code:）の記号と Space → 出る文字（US 配列。⇧ なし） */
const CODE_CHARS: Record<string, string> = {
  Backquote: "`",
  Backslash: "\\",
  BracketLeft: "[",
  BracketRight: "]",
  Comma: ",",
  Equal: "=",
  Minus: "-",
  Period: ".",
  Quote: "'",
  Semicolon: ";",
  Slash: "/",
  Space: " ",
};
/** Electron のメニューのキーに書ける記号（1 文字のキー） */
const ACCELERATOR_SYMBOLS = new Set([..."`~!@#$%^&*()-_=[]{}\\|;:'\",.<>/?"]);

/** キーの所を Electron のメニューのキーの名前に（書けなければ null） */
function acceleratorKeyOf(key: string, byCode: boolean): string | null {
  if (byCode) return /^(Key[A-Z]|Digit[0-9])$/.test(key) ? key.slice(-1) : key in CODE_CHARS ? (ACCELERATOR_KEYS[CODE_CHARS[key]] ?? CODE_CHARS[key]) : null;
  if (ACCELERATOR_KEYS[key]) return ACCELERATOR_KEYS[key];
  if (FUNCTION_KEY.test(key)) return key;
  if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase();
  return ACCELERATOR_SYMBOLS.has(key) ? key : null;
}

/**
 * キーの書き方を、アプリのメニューの項目のキー（Electron の書き方 "Shift+Command+R"）に（Mac の決まり）。メニューで受けると文字の入力を奪うかもしれないキー
 * （⌘・⌃ のない文字・Enter・矢印など。F1〜F24 は受ける）と、書けないキーは null（メニューの項目にキーを付けない。画面が自分で受ける）
 */
export function menuAcceleratorOf(combo: KeyCombo): string | null {
  const { mods, key, byCode } = parseCombo(combo);
  const name = acceleratorKeyOf(key, byCode);
  if (name === null || !(mods.includes("mod") || mods.includes("ctrl") || FUNCTION_KEY.test(name))) return null;
  return [...ordered(mods, MAC_ORDER).map((m) => ACCELERATOR_MODS[m]), name].join("+");
}

/** 1 文字のキー・名前で書くキー → キーの位置（US 配列。分からなければ空） */
function codeOfKey(key: string): string {
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  if (NAMED_KEYS.has(key) || FUNCTION_KEY.test(key)) return key;
  return Object.keys(CODE_CHARS).find((code) => CODE_CHARS[code] === key) ?? "";
}

/**
 * キーの書き方を、押したキーの知らせに（comboOf の逆。アプリのメニューから戻ってきたキーを、画面で押したキーとして渡し直す）。
 * matchKey でその書き方に合う（mod は Mac で ⌘、ほかで Ctrl。code: のキーは位置と US 配列で出る文字、ほかは出る文字と US 配列の位置）
 */
export function keyInputOf(combo: KeyCombo, mac = IS_MAC): KeyInput {
  const { mods, key, byCode } = parseCombo(combo);
  const modifiers = { metaKey: mac && mods.includes("mod"), ctrlKey: mods.includes("ctrl") || (!mac && mods.includes("mod")), altKey: mods.includes("alt"), shiftKey: mods.includes("shift") };
  if (!byCode) return { ...modifiers, key, code: codeOfKey(key) };
  return { ...modifiers, code: key, key: /^(Key[A-Z]|Digit[0-9])$/.test(key) ? key.slice(-1).toLowerCase() : (CODE_CHARS[key] ?? "") };
}
