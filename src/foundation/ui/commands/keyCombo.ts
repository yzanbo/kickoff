// キーの書き方（KeyCombo）の読み方・押したかの判定・表示・押したキーからの書き方。キーの登録の一覧（commands.ts）と、部品が自分で判定するキー（matchKeyOf）が同じ決まりで読む。
// 判定の決まり: 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘・ほかで Ctrl、ctrl はどこでも Control）・記号のキーは ⇧ を問わない・
// ⌥ つきは文字が変わるので code: のキーの位置で書く
import { IS_MAC, isComposing, isModifierKey, type KeyInput } from "@/foundation/ui/lib/keys";

/** キーの書き方: "mod+k"・"mod+shift+s"・"mod+["・"mod+alt+code:KeyT"・"ctrl+`"・"Enter"。mod は Mac で ⌘、ほかで Ctrl。ctrl はどこでも Control。code: はキーの位置で見る */
export type KeyCombo = string;

type Modifier = "mod" | "ctrl" | "shift" | "alt";
const MODIFIERS: readonly Modifier[] = ["mod", "ctrl", "shift", "alt"];
/** 修飾キーを並べる順: Mac はメニューと同じ ⌃⌥⇧⌘（変えたキーの保存の書き方もこの順）、ほかは Ctrl・Alt・Shift */
const MAC_ORDER: readonly Modifier[] = ["ctrl", "alt", "shift", "mod"];
const OTHER_ORDER: readonly Modifier[] = ["mod", "ctrl", "alt", "shift"];
const ordered = (mods: readonly Modifier[], order: readonly Modifier[]): Modifier[] => order.filter((m) => mods.includes(m));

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
 * 文字を打つキーか: 修飾キーがないか ⇧・⌥ だけで、文字・数字・記号・Space のキー（code: のキーの位置も）。文字を打つ欄では文字の入力になる
 * （⌥ は記号の入力。⌘・⌃ と一緒なら文字にならない）
 */
export function typesText(combo: KeyCombo): boolean {
  const { mods, key, byCode } = parseCombo(combo);
  return mods.every((m) => m === "shift" || m === "alt") && (byCode || key.length === 1);
}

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
export const DIGIT_COUNT = 9;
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

/** 修飾キーとキーの名前の表示（修飾キーは書いた順によらず、Mac は ⌃⌥⇧⌘ の順で続け、ほかは Ctrl・Alt・Shift の順に + でつなぐ） */
function labelOf(mods: readonly Modifier[], name: string, mac: boolean): string {
  return mac ? ordered(mods, MAC_ORDER).map((m) => MAC_NAMES[m]).join("") + name : [...ordered(mods, OTHER_ORDER).map((m) => OTHER_NAMES[m]), name].filter(Boolean).join("+");
}

/** キーの表示（Mac は "⇧⌘S"、ほかは "Ctrl+Shift+S"） */
export function keyLabel(combo: KeyCombo, mac = IS_MAC): string {
  const { mods, key, byCode } = parseCombo(combo);
  const plain = byCode ? key.replace(/^(Key|Digit)/, "") : key;
  const name = KEY_NAMES[plain] ?? (plain.length === 1 ? plain.toUpperCase() : plain);
  return labelOf(mods, name, mac);
}

/** 押している修飾キーの表示（キーを覚える欄で、修飾キーだけを押している間に出す。Mac は "⇧⌘"） */
export function modifiersLabel(held: HeldModifiers, mac = IS_MAC): string {
  return labelOf(heldModifiers(held, mac), "", mac);
}

/** 押している修飾キーを、書き方の名前に（Mac は ⌘ が mod・⌃ が ctrl、ほかは Ctrl が mod） */
function heldModifiers(held: HeldModifiers, mac: boolean): Modifier[] {
  const command = mac ? held.metaKey : held.ctrlKey;
  return [...(mac && held.ctrlKey ? (["ctrl"] as const) : []), ...(held.altKey ? (["alt"] as const) : []), ...(held.shiftKey ? (["shift"] as const) : []), ...(command ? (["mod"] as const) : [])];
}

/** 比べるための書き方（修飾キーを ⌃⌥⇧⌘ の順に並べ、1 文字のキーは小文字に。知らない修飾キーの名前は省く）。書いた順だけが違う 2 つは同じキー */
export function normalizeCombo(combo: KeyCombo): KeyCombo {
  const { mods, key, byCode } = parseCombo(combo);
  return [...ordered(mods, MAC_ORDER), byCode ? `code:${key}` : key.length === 1 ? key.toLowerCase() : key].join("+");
}

/** 2 つの書き方が同じキーか（書いた順・大文字小文字だけの違いは同じ） */
export const sameCombo = (a: KeyCombo, b: KeyCombo): boolean => normalizeCombo(a) === normalizeCombo(b);

/** 名前で書くキー（修飾キーで変わらない） */
const NAMED_KEYS = new Set(["Enter", "Escape", "Tab", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Insert", "Help"]);
const FUNCTION_KEY = /^F([1-9]|1[0-9]|2[0-4])$/;

/**
 * 押したキーの書き方（キーを覚える欄）。修飾キーだけ・日本語入力の変換中・書けないキー（英数・かな・送るだけで文字のないキーなど）は null。
 * ⌥ つきは文字が変わるので、英字・数字・記号・Space をキーの位置（code:）で書く。⇧ つきの数字も位置で書く。
 * ⇧ つきの記号は出た文字で書き、⇧ を書かない（判定が記号の ⇧ を問わないため。⌘⇧/ は "mod+?"）。どれも matchKey でその知らせに合う
 */
export function comboOf(e: KeyInput, mac = IS_MAC): KeyCombo | null {
  if (isComposing(e) || isModifierKey(e) || (!mac && e.metaKey)) return null;
  const code = e.code ?? "";
  const key = keyPartOf(e, code);
  if (key === null) return null;
  const symbol = !key.startsWith("code:") && isShiftedSymbol(key);
  const mods = heldModifiers({ ...e, shiftKey: e.shiftKey && !symbol }, mac);
  return [...ordered(mods, MAC_ORDER), key].join("+");
}

/** 押したキーの、書き方のキーの所（書けなければ null） */
function keyPartOf(e: KeyInput, code: string): string | null {
  if (NAMED_KEYS.has(e.key) || FUNCTION_KEY.test(e.key)) return e.key;
  if (code === "Space") return e.altKey ? "code:Space" : " ";
  if (/^Key[A-Z]$/.test(code)) return e.altKey || e.key.length !== 1 ? `code:${code}` : e.key.toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return e.altKey || e.shiftKey || !/^[0-9]$/.test(e.key) ? `code:${code}` : e.key;
  if (e.key.length !== 1 || e.key === " ") return null;
  return e.altKey && code ? `code:${code}` : e.key;
}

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
