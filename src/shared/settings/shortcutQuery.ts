// ショートカットの一覧を名前・キーで絞る読み方（設定の「ショートカット」の欄の探す欄と、AI の list_shortcuts が同じに絞る）。
// キーは表示の文（「⇧⌘U」「Enter」）どうしを、修飾キーの組とキーの名前に読んで比べる
import type { ShortcutReportRow } from "./shortcuts";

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

/** 文の中の見つかった所（[start, end) の並び。重ならず前から順） */
export type TextMarks = readonly (readonly [number, number])[];

/** 絞り込みの文に合った所（names・keyLabels と同じ並び。names は見つかった所、keyLabels は合ったか） */
export interface ShortcutQueryHit {
  names: TextMarks[];
  keys: boolean[];
}

/** text の中の needle（小文字）をすべて。小文字にして長さが変わる文（İ など）は位置がずれるので、合えば文の全部に印を付ける */
function marksOf(text: string, needle: string): TextMarks {
  const lower = text.toLowerCase();
  const marks: (readonly [number, number])[] = [];
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + needle.length)) marks.push([at, at + needle.length]);
  return marks.length > 0 && lower.length !== text.length ? [[0, text.length]] : marks;
}

/**
 * 絞り込みの文に合った所を返す関数（合わなければ null。文が空なら、どれも印なしで合う）。
 * names: 名前・効く場所・まとまりの名前など。どれかがその文を含めば合う（1 文字でも。「K」で「Docker」も出るので、見つかった所に印を付けて合った訳を見せる）。
 * keyLabels: キーの表示を 1 つずつ。修飾キーを書いたか、キーの名前だけ（「K」「Esc」「F2」）の文なら、そのキーを持てば合う
 */
export function shortcutQueryHits(query: string): (names: readonly string[], keyLabels: readonly string[]) => ShortcutQueryHit | null {
  const text = query.trim().toLowerCase();
  if (text === "") return (names, keyLabels) => ({ names: names.map(() => []), keys: keyLabels.map(() => false) });
  const wanted = parseKeyText(text);
  const keyMatch = (label: string): boolean => {
    if (wanted === null) return false;
    const has = parseKeyText(label);
    if (has === null) return false;
    // 修飾キーだけの文は、その修飾キーを含むキー。キーの名前だけの文（「K」「Esc」）は、修飾キーによらずそのキー。
    // 修飾キーとキーを書いた文は、修飾キーの組がちょうど同じキー（⇧⌘Enter で ⌘Enter は出さない）
    if (wanted.key === "") return wanted.mods.size > 0 && [...wanted.mods].every((m) => has.mods.has(m));
    if (has.key !== wanted.key) return false;
    return wanted.mods.size === 0 || (has.mods.size === wanted.mods.size && [...wanted.mods].every((m) => has.mods.has(m)));
  };
  return (names, keyLabels) => {
    const hit = { names: names.map((name) => marksOf(name, text)), keys: keyLabels.map(keyMatch) };
    return hit.names.some((marks) => marks.length > 0) || hit.keys.some(Boolean) ? hit : null;
  };
}

/** 絞り込みの文に合うかを見る関数（読み方は shortcutQueryHits） */
export function shortcutQueryMatcher(query: string): (names: readonly string[], keyLabels: readonly string[]) => boolean {
  const hits = shortcutQueryHits(query);
  return (names, keyLabels) => hits(names, keyLabels) !== null;
}

/** 一覧の行が絞り込みの文に合うかを見る関数（名前・効く場所・まとまりの名前と、1 つずつのキーで見る。探す欄と list_shortcuts が同じ項目で絞るように） */
export function shortcutRowMatcher(query: string): (row: Pick<ShortcutReportRow, "title" | "where" | "group" | "each_keys">) => boolean {
  const match = shortcutQueryMatcher(query);
  return (row) => match([row.title, row.where, row.group], row.each_keys);
}
