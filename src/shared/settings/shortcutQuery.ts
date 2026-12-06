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

/** 探す対象（all = 名前とキー / name = 名前・効く場所・まとまりの名前だけ / key = キーだけ） */
export const SHORTCUT_SEARCH_TARGETS = ["all", "name", "key"] as const;
export type ShortcutSearchTarget = (typeof SHORTCUT_SEARCH_TARGETS)[number];
export const SHORTCUT_SEARCH_TARGET_LABELS: Record<ShortcutSearchTarget, string> = { all: "すべて", name: "名前", key: "キー" };

/** 絞り込みで見る行の項目（名前・効く場所・まとまりの名前と、キーの表示を 1 つずつ） */
type QueryRow = Pick<ShortcutReportRow, "title" | "where" | "group" | "each_keys">;

/** 一覧の行の絞り込みで合った所（名前・効く場所・まとまりの名前と、each_keys と同じ並びのキーの表示の、見つかった所。空なら合っていない） */
export interface ShortcutRowHit {
  title: TextMarks;
  where: TextMarks;
  group: TextMarks;
  keys: TextMarks[];
}

/** text の中の needle（小文字）をすべて。小文字にして長さが変わる文（İ など）は位置がずれるので、合えば文の全部に印を付ける */
function marksOf(text: string, needle: string): TextMarks {
  const lower = text.toLowerCase();
  const marks: (readonly [number, number])[] = [];
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + needle.length)) marks.push([at, at + needle.length]);
  return marks.length > 0 && lower.length !== text.length ? [[0, text.length]] : marks;
}

/** has が wanted の修飾キーを全部持つか */
const hasAllMods = (has: ReadonlySet<Modifier>, wanted: ReadonlySet<Modifier>): boolean => [...wanted].every((m) => has.has(m));

/** キーの表示の部分（修飾キー 1 つずつとキーの名前。Mac の "⇧⌘K" も、ほかの "Ctrl+Shift+K" も） */
function labelParts(label: string): { start: number; end: number; mod: Modifier | null }[] {
  const parts: { start: number; end: number; mod: Modifier | null }[] = [];
  let at = 0;
  while (at < label.length && /[⌘⌃⌥⇧]/.test(label.charAt(at))) {
    parts.push({ start: at, end: at + 1, mod: MODIFIER_WORDS[label.charAt(at)] ?? null });
    at += 1;
  }
  // + でのつなぎ（最後の + はキーの「+」）
  for (const token of label.slice(at).split(/\+(?=.)/)) {
    if (token !== "") parts.push({ start: at, end: at + token.length, mod: MODIFIER_WORDS[token.toLowerCase()] ?? null });
    at += token.length + 1;
  }
  return parts;
}

/** 前から順の見つかった所の、隣り合うものをつなぐ（⌘ と K の印を「⌘K」1 つにする） */
function joinMarks(marks: readonly (readonly [number, number])[]): TextMarks {
  const joined: [number, number][] = [];
  for (const [start, end] of marks) {
    const last = joined.at(-1);
    if (last && last[1] === start) last[1] = end;
    else joined.push([start, end]);
  }
  return joined;
}

/**
 * キーの表示が絞り込みのキーの文に合えば、その中の合った部分を返す関数（合わなければ空。キーの文として読めなければ、どれにも合わない）。
 * 印は探した部分だけに付ける（「K」で探せば ⌘K の K だけ、「⌘」で探せば ⌘ だけ、「⌘K」で探せば ⌘K 全部）
 */
function keyMatcher(text: string): (label: string) => TextMarks {
  const wanted = parseKeyText(text);
  if (wanted === null) return () => [];
  const matches = (has: NonNullable<ReturnType<typeof parseKeyText>>): boolean => {
    // 修飾キーだけの文は、その修飾キーを含むキー。キーの名前だけの文（「K」「Esc」）は、修飾キーによらずそのキー。
    // 修飾キーとキーを書いた文は、修飾キーの組がちょうど同じキー（⇧⌘Enter で ⌘Enter は出さない）
    if (wanted.key === "") return wanted.mods.size > 0 && hasAllMods(has.mods, wanted.mods);
    if (has.key !== wanted.key) return false;
    return wanted.mods.size === 0 || (has.mods.size === wanted.mods.size && hasAllMods(has.mods, wanted.mods));
  };
  return (label) => {
    const has = parseKeyText(label);
    if (has === null || !matches(has)) return [];
    const parts = labelParts(label).filter((part) => (part.mod === null ? wanted.key !== "" : wanted.mods.has(part.mod)));
    return joinMarks(parts.map((part) => [part.start, part.end] as const));
  };
}

/**
 * 一覧の行が絞り込みの文に合った所を返す関数（合わなければ null。文が空なら、どれも印なしで合う）。探す欄と list_shortcuts が同じ項目で絞るように、ここだけで読む。
 * 名前・効く場所・まとまりの名前: どれかがその文を含めば合う（1 文字でも。「K」で「Docker」も出るので、見つかった所に印を付けて合った訳を見せる）。
 * each_keys: キーの表示を 1 つずつ。修飾キーを書いたか、キーの名前だけ（「K」「Esc」「F2」）の文なら、そのキーを持てば合う（チップの表示 ⌃1〜⌃9 では比べない）。
 * target で、名前だけ・キーだけに絞る（見ないほうは印も付けない）
 */
export function shortcutRowHits(
  query: string,
  target: ShortcutSearchTarget = "all",
): (row: QueryRow) => ShortcutRowHit | null {
  const text = query.trim().toLowerCase();
  const keyMatch = target === "name" ? (): TextMarks => [] : keyMatcher(text);
  const nameMarks = (name: string): TextMarks => (target === "key" ? [] : marksOf(name, text));
  return (row) => {
    if (text === "") return { title: [], where: [], group: [], keys: row.each_keys.map(() => []) };
    const hit = { title: nameMarks(row.title), where: nameMarks(row.where), group: nameMarks(row.group), keys: row.each_keys.map(keyMatch) };
    return [hit.title, hit.where, hit.group, ...hit.keys].some((marks) => marks.length > 0) ? hit : null;
  };
}

/** 一覧の行が絞り込みの文に合うかを見る関数（読み方は shortcutRowHits） */
export function shortcutRowMatcher(query: string): (row: QueryRow) => boolean {
  const hits = shortcutRowHits(query);
  return (row) => hits(row) !== null;
}
