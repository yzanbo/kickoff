// キーの書き方（KeyCombo）の読み方・押したかの判定・表示・押したキーからの書き方。キーの登録の一覧（commands.ts）と、部品が自分で判定するキー（matchKeyOf）が同じ決まりで読む。
// 判定の決まり: 修飾キーはちょうど書いたものだけ（mod は Mac で ⌘・ほかで Ctrl、ctrl はどこでも Control）・記号のキーは ⇧ を問わない・
// ⌥ つきは文字が変わるので code: のキーの位置で書く
import { FUNCTION_KEY, IS_MAC, isComposing, isModifierKey, type KeyInput } from "@/foundation/ui/lib/keys";
import { createLruMap } from "@/foundation/ui/lib/lruMap";
import { doubleTapOf, isSequence, splitSteps } from "./keySteps";

/** キーの書き方: "mod+k"・"mod+shift+s"・"mod+["・"mod+alt+code:KeyT"・"ctrl+`"・"Enter"。mod は Mac で ⌘、ほかで Ctrl。ctrl はどこでも Control。code: はキーの位置で見る */
export type KeyCombo = string;

export type Modifier = "mod" | "ctrl" | "shift" | "alt";
const MODIFIERS: readonly Modifier[] = ["mod", "ctrl", "shift", "alt"];
/** 修飾キーを並べる順: Mac はメニューと同じ ⌃⌥⇧⌘（変えたキーの保存の書き方もこの順）、ほかは Ctrl・Alt・Shift */
export const MAC_ORDER: readonly Modifier[] = ["ctrl", "alt", "shift", "mod"];
const OTHER_ORDER: readonly Modifier[] = ["mod", "ctrl", "alt", "shift"];
export const ordered = (mods: readonly Modifier[], order: readonly Modifier[]): Modifier[] => order.filter((m) => mods.includes(m));

/**
 * キーの書き方を、修飾キーの名前（書いた順・小文字。知らない名前もそのまま）とキー（code: も付けたまま）に分ける。
 * 最後の "+" の後ろがキー（"mod++" のキーは "+"）。ほかのキーの書き方（Monaco のキーなど）に直すときも、この分け方で読む
 */
export function splitCombo(combo: KeyCombo): { mods: string[]; key: string } {
  const at = combo.endsWith("++") ? combo.length - 1 : combo.lastIndexOf("+") + 1;
  return { mods: combo.slice(0, Math.max(0, at - 1)).toLowerCase().split("+").filter(Boolean), key: combo.slice(at) };
}

/** 分けたキーの書き方（同じ書き方には覚えた同じ値を返すので、読む側は書き換えない） */
export interface ParsedCombo {
  readonly mods: readonly Modifier[];
  readonly key: string;
  readonly byCode: boolean;
}

/** 覚える書き方の数の上限（宣言と変えたキーは数百。読み込んだファイルの書き方で増え続けないように） */
const PARSED_LIMIT = 4096;
/** 判定は keydown のたびに全部の項目のキーを読むので、同じ書き方は 1 回だけ分ける */
const parsedCombos = createLruMap<KeyCombo, ParsedCombo>(PARSED_LIMIT);

/** キーの書き方を、書いた順の修飾キー（知らない名前は省く）とキーに分ける（code: のキーは byCode） */
export function parseCombo(combo: KeyCombo): ParsedCombo {
  const known = parsedCombos.get(combo);
  if (known) return known;
  const { mods: names, key } = splitCombo(combo);
  const mods = names.filter((m): m is Modifier => MODIFIERS.includes(m as Modifier));
  const parsed = key.startsWith("code:") ? { mods, key: key.slice(5), byCode: true } : { mods, key, byCode: false };
  parsedCombos.set(combo, parsed);
  return parsed;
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
  if (isSequence(combo)) return false;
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
  // 2 回押すキーは 1 回の知らせでは合わない（keySequences.ts が続けて見る）
  if (isSequence(combo)) return false;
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
  return !isSequence(combo) && mods.length > 0 && holdsCommandKeys(held, mods, mac) && held.shiftKey === mods.includes("shift") && held.altKey === mods.includes("alt");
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
  if (isSequence(combo)) return -1;
  const match = DIGIT_KEY.exec(splitCombo(combo).key);
  return match ? Number(match[1]) - 1 : -1;
}

/**
 * 1〜9 をまとめて持つ項目のキーを、修飾キーの組ごとの 9 つに分ける（書いた順。キーがなければ空）。
 * 組ごとに同じ修飾キーで数字のキー 1〜9 が順にそろっていなければ null
 */
export function digitGroupsOf(keys: readonly KeyCombo[]): KeyCombo[][] | null {
  if (keys.length % DIGIT_COUNT !== 0) return null;
  const groups: KeyCombo[][] = [];
  for (let start = 0; start < keys.length; start += DIGIT_COUNT) {
    const group = keys.slice(start, start + DIGIT_COUNT);
    const mods = splitCombo(group.at(0) ?? "").mods.join("+");
    if (group.some((combo, n) => splitCombo(combo).mods.join("+") !== mods || digitOf(combo) !== n)) return null;
    groups.push(group);
  }
  return groups;
}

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

/** キーの位置（code: の後ろ）→ ⇧ なしで出る文字（US 配列。英字は大文字。US 配列にない位置は undefined） */
export const charOfCode = (code: string): string | undefined => (/^(Key[A-Z]|Digit[0-9])$/.test(code) ? code.slice(-1) : CODE_CHARS[code]);

/** 出る文字 → キーの位置（記号と Space だけ。US 配列。なければ undefined） */
export const codeOfChar = (char: string): string | undefined => Object.keys(CODE_CHARS).find((code) => CODE_CHARS[code] === char);

const MAC_NAMES: Record<Modifier, string> = { mod: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥" };
const OTHER_NAMES: Record<Modifier, string> = { mod: "Ctrl", ctrl: "Ctrl", shift: "Shift", alt: "Alt" };
/**
 * キーの名前の表示。矢印・⌫ は記号、Enter・Esc・Tab・Space は文の中でも読めるよう言葉（「Enter で送る」）。
 * US 配列にないキーの位置（JIS の ¥・_）は刻んである文字。押すキーでない「クリック」などは、一覧の「クリックと一緒」の行だけが書く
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
  IntlYen: "¥",
  IntlRo: "_",
  click: "クリック",
  wheel: "ホイール",
  drag: "ドラッグ",
};

/** 修飾キーとキーの名前の表示（修飾キーは書いた順によらず、Mac は ⌃⌥⇧⌘ の順で続け、ほかは Ctrl・Alt・Shift の順に + でつなぐ） */
function labelOf(mods: readonly Modifier[], name: string, mac: boolean): string {
  return mac ? ordered(mods, MAC_ORDER).map((m) => MAC_NAMES[m]).join("") + name : [...ordered(mods, OTHER_ORDER).map((m) => OTHER_NAMES[m]), name].filter(Boolean).join("+");
}

/** キーの表示（Mac は "⇧⌘S"、ほかは "Ctrl+Shift+S"。キーの位置は出る文字で、"alt+code:Quote" は "⌥'"。2 回押すキーは "⇧⇧"・"⌘K ⌘S"） */
export function keyLabel(combo: KeyCombo, mac = IS_MAC): string {
  const tap = doubleTapOf(combo);
  if (tap) return mac ? MAC_NAMES[tap].repeat(2) : `${OTHER_NAMES[tap]} ${OTHER_NAMES[tap]}`;
  const steps = splitSteps(combo);
  if (steps.length > 1) return steps.map((step) => keyLabel(step, mac)).join(" ");
  const { mods, key, byCode } = parseCombo(combo);
  const plain = byCode ? (charOfCode(key) ?? key) : key;
  const name = KEY_NAMES[plain] ?? (plain.length === 1 ? plain.toUpperCase() : plain);
  return labelOf(mods, name, mac);
}

/** 押している修飾キーの表示（キーを覚える欄で、修飾キーだけを押している間に出す。Mac は "⇧⌘"） */
export function modifiersLabel(held: HeldModifiers, mac = IS_MAC): string {
  return labelOf(heldModifiers(held, mac), "", mac);
}

/** 押している修飾キーを、書き方の名前に（⌃⌥⇧⌘ の順。Mac は ⌘ が mod・⌃ が ctrl、ほかは Ctrl が mod） */
function heldModifiers(held: HeldModifiers, mac: boolean): Modifier[] {
  const on: Record<Modifier, boolean> = { ctrl: mac && held.ctrlKey, alt: held.altKey, shift: held.shiftKey, mod: mac ? held.metaKey : held.ctrlKey };
  return MAC_ORDER.filter((m) => on[m]);
}

/** 比べるための書き方（修飾キーを ⌃⌥⇧⌘ の順に並べ、1 文字のキーは小文字に。知らない修飾キーの名前は省く）。書いた順だけが違う 2 つは同じキー */
export function normalizeCombo(combo: KeyCombo): KeyCombo {
  const steps = splitSteps(combo);
  if (steps.length > 1) return doubleTapOf(combo) ? combo : steps.map(normalizeCombo).join(" ");
  const { mods, key, byCode } = parseCombo(combo);
  return [...ordered(mods, MAC_ORDER), byCode ? `code:${key}` : key.length === 1 ? key.toLowerCase() : key].join("+");
}

/** 2 つの書き方が同じキーか（書いた順・大文字小文字だけの違いは同じ） */
export const sameCombo = (a: KeyCombo, b: KeyCombo): boolean => normalizeCombo(a) === normalizeCombo(b);

/** 2 つのキーの並びが同じか（並びの順も見る。書いた順・大文字小文字だけが違うキーは同じ） */
export const sameKeyList = (a: readonly KeyCombo[], b: readonly KeyCombo[]): boolean => a.length === b.length && a.every((combo, i) => sameCombo(combo, b.at(i) ?? ""));

/** 1 つの項目に覚えるキーの数の上限（1〜9 をまとめて持つ項目は、修飾キーの組ごとに 9 つ） */
const MAX_KEYS = 64;
/** 1 つのキーの書き方の長さの上限 */
const MAX_COMBO_LENGTH = 64;

/** 保存・読み込みのキーの並びの形か（キーの書き方の配列。空の並び = キーを全部外した。書き方として読めるかは見ない） */
export const isKeyList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length <= MAX_KEYS && value.every((combo) => typeof combo === "string" && combo.length > 0 && combo.length <= MAX_COMBO_LENGTH);

/** 名前で書くキー（修飾キーで変わらない） */
export const NAMED_KEYS = new Set(["Enter", "Escape", "Tab", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Insert", "Help"]);

/**
 * キーの書き方として読めるか（読み込んだファイルの値を確かめる）: 知っている修飾キーを重ねずに書き、キーは名前で書くキー・F キー・1 文字・キーの位置（code:）。
 * 2 回押すキーは、同じ修飾キーを 2 回か、読めるキーを 2 つ。
 * 読めない書き方を保存しても、どのキーにも合わないまま一覧に出てしまうため
 */
export function isKeyCombo(combo: string): boolean {
  const steps = splitSteps(combo);
  if (steps.length > 1) return doubleTapOf(combo) !== null || steps.every(isKeyCombo);
  const { mods, key } = splitCombo(combo);
  if (mods.some((m) => !MODIFIERS.includes(m as Modifier)) || new Set(mods).size !== mods.length) return false;
  if (key.startsWith("code:")) return /^code:[A-Z][A-Za-z0-9]+$/.test(key);
  return NAMED_KEYS.has(key) || FUNCTION_KEY.test(key) || [...key].length === 1;
}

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
  return [...heldModifiers({ ...e, shiftKey: e.shiftKey && !symbol }, mac), key].join("+");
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
