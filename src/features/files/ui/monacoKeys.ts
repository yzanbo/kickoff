// キーの登録の一覧の項目のキー（KeyCombo）を、Monaco のキー（KeyMod と KeyCode を足した数）に直す。
// ファイルのエディタ（Monaco）は自分のキー（⌘F の Monaco の検索の欄など）に当たると止める（preventDefault と stopPropagation）ので、
// Kickoff が足すキー（保存・折り返し・検索）は部品の keydown でなく Monaco に登録し、Monaco のキーより先に効かせる。登録するキーは、その項目のいまのキーから作る
import { codeOfKey, currentKeysOf, isSequence, keySequence, splitCombo, type KeyCombo, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import type { KeyCode } from "./monacoEditor";

/** Monaco のキーの名前（KeyCode の名前） */
type MonacoKeyName = keyof typeof KeyCode;

/** Monaco の修飾キーとキーの数（monacoEditor の KeyMod・KeyCode を渡す。テストでは中身だけの物を渡せる。渡した KeyCode にない名前のキーは直せない） */
export interface MonacoKeyTable {
  readonly KeyMod: { readonly CtrlCmd: number; readonly WinCtrl: number; readonly Shift: number; readonly Alt: number };
  readonly KeyCode: { readonly [name in MonacoKeyName]?: number };
}

/**
 * キーの書き方の修飾キー → Monaco の修飾キー。mod は Mac で ⌘・ほかで Ctrl（CtrlCmd）、ctrl は Mac の Control（WinCtrl）。
 * Kickoff は Mac だけを考えるので、ほかの OS で WinCtrl が Windows キーになるずれは見ない
 */
const MODIFIERS: Readonly<Partial<Record<string, keyof MonacoKeyTable["KeyMod"]>>> = { mod: "CtrlCmd", ctrl: "WinCtrl", shift: "Shift", alt: "Alt" };

/** キーの位置の名前のうち、Monaco の名前が違うもの（矢印。ほかの英字・数字・記号・Space は、キーの位置の名前が Monaco の名前） */
const RENAMED: Readonly<Partial<Record<string, string>>> = { ArrowUp: "UpArrow", ArrowDown: "DownArrow", ArrowLeft: "LeftArrow", ArrowRight: "RightArrow" };

/** Monaco に登録するキーの名前（英字・数字・F1〜F24・名前のキー・矢印・記号のキーの位置。修飾キーだけ・テンキー・メディアのキーは入れない） */
const MONACO_KEY =
  /^(Key[A-Z]|Digit\d|F([1-9]|1\d|2[0-4])|Enter|Escape|Tab|Space|Backspace|Delete|Insert|Home|End|PageUp|PageDown|(Up|Down|Left|Right)Arrow|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|Backslash|BracketRight|Quote)$/;
const isMonacoKey = (name: string): name is MonacoKeyName => MONACO_KEY.test(name);

/** キーの書き方の最後（キー。code: はキーの位置）の、Monaco のキーの名前（1 文字の英字は大文字・小文字を区別しない。直せなければ null） */
function monacoKeyName(key: string): MonacoKeyName | null {
  const byCode = key.startsWith("code:");
  const raw = byCode ? key.slice("code:".length) : key;
  const name = RENAMED[raw] ?? (byCode ? raw : codeOfKey(raw) || raw);
  return isMonacoKey(name) ? name : null;
}

/**
 * キーの書き方 1 つを Monaco のキーにする。直せなければ null（Monaco にないキー・渡した KeyCode にないキー・書き方にない修飾キー・
 * ⇧ で出る記号（+ ? など。配列でキーの位置が違う）・2 回押すキー（Kickoff が先に受ける））。記号は、⇧ を問わない Kickoff の判定（keyCombo）と違い、Monaco では ⇧ もちょうど比べる
 */
export function monacoKeybinding(combo: KeyCombo, table: MonacoKeyTable): number | null {
  if (isSequence(combo)) return null;
  const { mods, key } = splitCombo(combo);
  const name = monacoKeyName(key);
  let binding = name === null ? undefined : table.KeyCode[name];
  if (binding === undefined) return null;
  for (const mod of mods) {
    const modifier = MODIFIERS[mod];
    if (modifier === undefined) return null;
    binding |= table.KeyMod[modifier];
  }
  return binding;
}

/** その項目のいまのキーを、Monaco のキーにする（書いた順。直せないキーは省く。なければ空。overrides を省けば、いま保存している変えたキー） */
export function monacoKeybindings(entry: KeyEntry, table: MonacoKeyTable, overrides?: KeyOverrides): number[] {
  return currentKeysOf(entry, overrides)
    .map((combo) => monacoKeybinding(combo, table))
    .filter((binding) => binding !== null);
}

/** Monaco のキーの 1 回分（修飾キーと、KeyCodeUtils.toString で読んだキーの名前） */
export interface MonacoChord {
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  name: string;
}

/** Monaco のキーの名前（KeyCodeUtils.toString）→ キーの書き方のキー（英字は小文字・矢印・Space・名前のキー・F キー・記号。テンキーなど直せないものは null） */
function keyOfMonacoName(name: string): string | null {
  if (/^[A-Z]$/.test(name)) return name.toLowerCase();
  if (/^[0-9]$/.test(name) || /^F([1-9]|1\d|2[0-4])$/.test(name)) return name;
  const arrow = Object.entries(RENAMED).find(([, monaco]) => monaco === name)?.at(0);
  if (arrow) return arrow;
  if (name === "Space") return " ";
  if (["Enter", "Escape", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown"].includes(name)) return name;
  return [...name].length === 1 && !/[\p{L}\p{N}\s]/u.test(name) ? name : null;
}

/**
 * Monaco の既定のキー（1 回か 2 回続ける）を、キーの書き方にする（Mac の決まり: ⌘ は mod・Control は ctrl。直せないキーがあれば null）。
 * エディタの専用のキーを一覧に載せる（monacoKeyList.ts）・付けるキーと比べるため
 */
export function comboOfMonacoChords(chords: readonly MonacoChord[]): KeyCombo | null {
  const steps = chords.map((chord) => {
    const key = keyOfMonacoName(chord.name);
    if (key === null) return null;
    const mods = [chord.ctrlKey && "ctrl", chord.altKey && "alt", chord.shiftKey && "shift", chord.metaKey && "mod"].filter((m) => m !== false);
    return [...mods, key].join("+");
  });
  const [first, second] = steps;
  if (first == null || steps.length > 2 || steps.some((step) => step === null)) return null;
  return second == null ? first : keySequence(first, second);
}
