// キーの書き方（KeyCombo）を、ほかの書き方に直す: アプリのメニューの項目のキー（Electron の書き方）・押したキーの知らせ（メニューから戻ってきたキーを渡し直す）・
// 読み上げの aria-keyshortcuts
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

/** 読み上げ（aria-keyshortcuts）の修飾キーの名前（Mac の ⌘ は Meta・⌥ は Alt） */
const ARIA_MODS: Record<Modifier, string> = { ctrl: "Control", alt: "Alt", shift: "Shift", mod: "Meta" };
/** US 配列で ⇧ と一緒に打つ記号 → ⇧ なしで出る文字（読み上げは出る文字でなく押すキーで書く。"%" は "Shift+5"） */
const US_SHIFTED: Record<string, string> = {
  "~": "`",
  "!": "1",
  "@": "2",
  "#": "3",
  $: "4",
  "%": "5",
  "^": "6",
  "&": "7",
  "*": "8",
  "(": "9",
  ")": "0",
  _: "-",
  "{": "[",
  "}": "]",
  "|": "\\",
  ":": ";",
  '"': "'",
  "<": ",",
  ">": ".",
  "?": "/",
};
/** 押すキーでない操作（一覧の「クリックと一緒」の行） */
const POINTER_KEYS = new Set(["click", "wheel", "drag"]);

/**
 * キーの書き方を、読み上げの aria-keyshortcuts の書き方（"Shift+Meta+K"。修飾キーを先に ⌃⌥⇧⌘ の順）に。押すキーで書くので、⇧ で出る記号は
 * ⇧ と元のキー（US 配列。"mod+?" は "Shift+Meta+/"）、Space と + は名前（"Space"・"Plus"）。クリックなど押すキーでない操作・書けないキーは null
 */
export function ariaKeyOf(combo: KeyCombo, mac = IS_MAC): string | null {
  const { mods, key, byCode } = parseCombo(combo);
  if (POINTER_KEYS.has(key)) return null;
  const char = byCode ? (/^(Key[A-Z]|Digit[0-9])$/.test(key) ? key.slice(-1) : CODE_CHARS[key]) : key;
  if (char === undefined || char === "") return null;
  const unshifted = US_SHIFTED[char];
  const name = char === " " || char === "Space" ? "Space" : char === "+" ? "Plus" : (unshifted ?? (char.length === 1 ? char.toUpperCase() : char));
  const all = unshifted !== undefined && !mods.includes("shift") ? [...mods, "shift" as const] : mods;
  // Mac 以外は mod も ctrl も Control（2 つ書いても 1 つ）
  const names = ordered(all, MAC_ORDER).map((m) => (mac || m !== "mod" ? ARIA_MODS[m] : ARIA_MODS.ctrl));
  return [...new Set(names), name].join("+");
}

/** 項目のキー全部の aria-keyshortcuts（空白でつなぐ。書けるキーがなければ null） */
export function ariaKeysOf(combos: readonly KeyCombo[], mac = IS_MAC): string | null {
  const keys = [...new Set(combos.flatMap((combo) => ariaKeyOf(combo, mac) ?? []))];
  return keys.length > 0 ? keys.join(" ") : null;
}
