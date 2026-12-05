// ショートカットの一覧の計算: まとまりごとの行（効く場所・キーのチップ・既定から変えたか）と、名前・キーでの絞り込み。部品は ShortcutSettings
import { currentKeysOf, defaultKeysOf, isChangeable, keyLabel, sameCombo, whereOf, type KeyCombo, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { SHORTCUT_CATEGORIES, SHORTCUT_CATEGORY_LABELS, SHORTCUT_LAYOUT, type ShortcutCategory } from "./layout";

/** キーのチップ（1〜9 をまとめて持つ項目は、修飾キーの組ごとに 1 つで、9 つのキーを持つ） */
export interface KeyChip {
  label: string;
  keys: readonly KeyCombo[];
}

export interface ShortcutRow {
  entry: KeyEntry;
  /** 効く場所（バッジ） */
  where: string;
  /** 利用者が変えられる（変えられないキーは見るだけ） */
  changeable: boolean;
  /** 既定のキーから変えている */
  changed: boolean;
  /** いまのキー（書いた順。なければ空 = 「なし」） */
  chips: KeyChip[];
}

export interface ShortcutGroup {
  category: ShortcutCategory;
  label: string;
  rows: ShortcutRow[];
}

const DIGIT_COUNT = 9;

/** いまのキーのチップ（書いた順。1〜9 をまとめて持つ項目は 9 つずつ「⌃1〜⌃9」にまとめる） */
export function chipsOf(entry: KeyEntry, keys: readonly KeyCombo[], mac = IS_MAC): KeyChip[] {
  if (!("digits" in entry && entry.digits)) return keys.map((combo) => ({ label: keyLabel(combo, mac), keys: [combo] }));
  const chips: KeyChip[] = [];
  for (let start = 0; start < keys.length; start += DIGIT_COUNT) {
    const group = keys.slice(start, start + DIGIT_COUNT);
    chips.push({ label: `${keyLabel(group.at(0) ?? "", mac)}〜${keyLabel(group.at(-1) ?? "", mac)}`, keys: group });
  }
  return chips;
}

/** 2 つのキーの並びが同じか（書いた順・大文字小文字だけの違いは同じ） */
const sameKeyList = (a: readonly KeyCombo[], b: readonly KeyCombo[]): boolean => a.length === b.length && a.every((combo, i) => sameCombo(combo, b.at(i) ?? ""));

export function rowOf(entry: KeyEntry, overrides: KeyOverrides, mac = IS_MAC): ShortcutRow {
  const keys = currentKeysOf(entry, overrides);
  const changeable = isChangeable(entry);
  return { entry, where: whereOf(entry), changeable, changed: changeable && !sameKeyList(keys, defaultKeysOf(entry)), chips: chipsOf(entry, keys, mac) };
}

/** 既定から変えている操作の数（変えられないキーは数えない） */
export const changedCount = (entries: readonly KeyEntry[], overrides: KeyOverrides): number => entries.filter((entry) => rowOf(entry, overrides).changed).length;

/**
 * まとまりごとの行（まとまりの順と、まとまりの中の並びは layout.ts。変えられないキーはまとまりの下に寄せる）。
 * 絞り込む文があれば、名前・効く場所・まとまりの名前にその文を含む行と、そのキーを持つ行だけ（行のないまとまりは出さない）
 */
export function shortcutGroups(entries: readonly KeyEntry[], overrides: KeyOverrides, query = "", mac = IS_MAC): ShortcutGroup[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const match = queryMatcher(query, mac);
  return SHORTCUT_CATEGORIES.flatMap((category) => {
    const label = SHORTCUT_CATEGORY_LABELS[category];
    const rows = SHORTCUT_LAYOUT[category].flatMap((id) => {
      const entry = byId.get(id);
      return entry ? [rowOf(entry, overrides, mac)] : [];
    });
    const ordered = [...rows.filter((row) => row.changeable), ...rows.filter((row) => !row.changeable)];
    const shown = ordered.filter((row) => match(row, label));
    return shown.length > 0 ? [{ category, label, rows: shown }] : [];
  });
}

type Modifier = "ctrl" | "alt" | "shift" | "mod";
/** 絞り込みで修飾キーとして読む記号と言葉（Mac の記号のほか、打ちやすい英語の名前） */
const MODIFIER_WORDS: Record<string, Modifier> = {
  "⌃": "ctrl",
  ctrl: "ctrl",
  control: "ctrl",
  "⌥": "alt",
  opt: "alt",
  option: "alt",
  alt: "alt",
  "⇧": "shift",
  shift: "shift",
  "⌘": "mod",
  cmd: "mod",
  command: "mod",
};
/** 絞り込みで同じキーとして読む名前（表示の名前へ） */
const KEY_ALIASES: Record<string, string> = { return: "enter", "↵": "enter", escape: "esc", up: "↑", down: "↓", left: "←", right: "→", backspace: "⌫", delete: "⌦", del: "⌦" };

/** キーの文（「⇧⌘U」「cmd shift u」「⌘+」）を、修飾キーの組とキーの名前（小文字。なければ空）に。キーが 2 つ以上なら null（名前の文） */
export function parseKeyText(text: string): { mods: ReadonlySet<Modifier>; key: string } | null {
  const spaced = text.toLowerCase().replace(/[⌘⌃⌥⇧]/g, (m) => ` ${m} `);
  // cmd+shift+u のような + でのつなぎは分ける（最後の + はキーの「+」）
  const tokens = spaced
    .trim()
    .split(/\s+/)
    .flatMap((token) => (token.length > 1 ? token.split(/\+(?=.)/) : [token]))
    .filter(Boolean);
  const mods = new Set<Modifier>();
  const keys: string[] = [];
  for (const token of tokens) {
    const mod = MODIFIER_WORDS[token];
    if (mod) mods.add(mod);
    else keys.push(KEY_ALIASES[token] ?? token);
  }
  if (keys.length > 1 || tokens.length === 0) return null;
  return { mods, key: keys.at(0) ?? "" };
}

/** 絞り込みの文に合う行か（名前・効く場所・まとまりの名前を含む、またはそのキーを持つ） */
function queryMatcher(query: string, mac: boolean): (row: ShortcutRow, category: string) => boolean {
  const text = query.trim().toLowerCase();
  if (text === "") return () => true;
  const wanted = parseKeyText(text);
  // 修飾キーを書いたか、キーの名前だけ（「Esc」「F2」）なら、キーでも探す
  const keyMatch = (combo: KeyCombo): boolean => {
    if (wanted === null) return false;
    const has = parseKeyText(keyLabel(combo, mac));
    if (has === null) return false;
    const sameMods = [...wanted.mods].every((m) => has.mods.has(m)) && (wanted.key === "" || has.mods.size === wanted.mods.size);
    return sameMods && (wanted.key === "" ? wanted.mods.size > 0 : has.key === wanted.key);
  };
  return (row, category) =>
    [row.entry.title, row.where, category].some((name) => name.toLowerCase().includes(text)) || row.chips.some((chip) => chip.keys.some(keyMatch));
}
