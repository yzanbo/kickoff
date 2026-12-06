// ショートカットの一覧の下に畳んで載せる、エディタの専用のキーの計算: 行（名前・キーのチップ・Kickoff のキーが先に動くときの添え書き）と絞り込み、
// キーを付けるときにエディタのキーと同じなら出す知らせ。部品は EditorKeyGroups・ShortcutRow
import { currentKeysOf, firstStepOf, isChangeable, isCommand, isSequence, keyLabel, placesOf, sameCombo, type Command, type KeyChip, type KeyCombo, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { shortcutRowHits, type ShortcutSearchTarget, type TextMarks } from "@shared/settings/shortcutQuery";
import type { EditorKeyList, EditorKeyRow } from "@/features/settings/ui/points";

/** 読み込んだエディタのキー（読めなければ rows が null） */
export interface LoadedEditorKeys {
  list: EditorKeyList;
  rows: readonly EditorKeyRow[] | null;
}

/** 一覧の 1 行（note は Kickoff のキーが先に動くので、エディタの中では動かないときの添え書き） */
export interface EditorKeyShownRow {
  row: EditorKeyRow;
  chips: KeyChip[];
  note: string | null;
  /** 絞り込みで合った所（名前と、キーのチップの番号 → 合った部分。探していなければ null） */
  found: { title: TextMarks; chips: ReadonlyMap<number, TextMarks> } | null;
}

/** 同じキーか（2 つ続けるキーも。書き方の違いは同じキーとして見る） */
const holds = (keys: readonly KeyCombo[], combo: KeyCombo): boolean => keys.some((k) => sameCombo(k, combo));

/** when を持つどこでも効く操作が、エディタ（文字を打つ欄）の中で走るか（部品は DOM で確かめる runsInEditor を渡す。省けば走るとみなす） */
export type RunsInEditor = (command: Command) => boolean;
const alwaysRuns: RunsInEditor = () => true;

/**
 * エディタの場所 place の中で、そのキー（2 つ続けるキーなら 1 つ目）で Kickoff のどの操作が先に動くか（なければ null。殻の useCommandShortcuts・partKeyTurn と同じ前提）:
 * どこでも効く 2 つ続けるキーの 1 つ目なら、Kickoff が先に 2 つ目を待ち始める。その場所の項目がそのキーを持てばエディタに任せる（Kickoff がエディタに足したキーなら
 * その操作、変えられないキー（エディタ自身のキー・shadowsEverywhere）ならエディタが動くので null）。その場所の項目になければ、どこでも効く操作が先に動く
 */
export function kickoffFirstOf(
  combo: KeyCombo,
  place: string,
  entries: readonly KeyEntry[],
  overrides: KeyOverrides,
  runsInEditor: RunsInEditor = alwaysRuns,
): KeyEntry | null {
  const step = firstStepOf(combo);
  const starter = entries.find((entry) => isCommand(entry) && currentKeysOf(entry, overrides).some((k) => isSequence(k) && sameCombo(firstStepOf(k), step)));
  if (starter) return starter;
  const holders = entries.filter((entry) => holds(currentKeysOf(entry, overrides), step));
  const inPlace = holders.filter((entry) => !isCommand(entry) && placesOf(entry).includes(place));
  if (inPlace.length > 0) return inPlace.find(isChangeable) ?? null;
  return holders.find((entry) => isCommand(entry) && runsInEditor(entry)) ?? null;
}

/**
 * 行に添える「エディタの中では Kickoff の『〇〇』が先に動くので動きません」（その場所でキーが全部そうなるときだけ。ほかのキーで動くなら、そのキーのチップを見れば分かる）。
 * エディタの場所が複数（ノートの本文と SQL の入力欄）で一部の場所だけなら、場所の名前を添える
 */
function noteOf(row: EditorKeyRow, list: EditorKeyList, entries: readonly KeyEntry[], overrides: KeyOverrides, runsInEditor: RunsInEditor): string | null {
  const taken = list.places.flatMap((place) => {
    const firsts = row.keys.map((combo) => kickoffFirstOf(combo, place, entries, overrides, runsInEditor));
    const first = firsts.at(0);
    return first && firsts.every((f) => f !== null) ? [{ place, first }] : [];
  });
  const first = taken.at(0)?.first;
  if (!first) return null;
  if (taken.length === list.places.length && taken.every((t) => t.first === first)) return `エディタの中では Kickoff の「${first.title}」が先に動くので動きません`;
  return taken.map((t) => `${t.place}では Kickoff の「${t.first.title}」が先に動くので動きません`).join("。");
}

/** エディタのキーのまとまりの行（絞り込みに合った行だけ。query が空なら全部） */
export function editorKeyRowsOf(
  loaded: LoadedEditorKeys,
  entries: readonly KeyEntry[],
  overrides: KeyOverrides,
  query: string,
  target: ShortcutSearchTarget,
  runsInEditor: RunsInEditor = alwaysRuns,
  mac = IS_MAC,
): EditorKeyShownRow[] {
  const hits = shortcutRowHits(query, target);
  return (loaded.rows ?? []).flatMap((row) => {
    const labels = row.keys.map((combo) => keyLabel(combo, mac));
    const hit = hits({ title: row.title, where: loaded.list.label, group: loaded.list.label, each_keys: labels });
    if (hit === null) return [];
    const found = { title: hit.title, chips: new Map(hit.keys.flatMap((marks, i) => (marks.length > 0 ? [[i, marks] as const] : []))) };
    const chips = row.keys.map((combo, i) => ({ label: labels.at(i) ?? "", keys: [combo] }));
    return [{ row, chips, note: noteOf(row, loaded.list, entries, overrides, runsInEditor), found: query.trim() ? found : null }];
  });
}

/**
 * entry にキー keys を付けたときに、エディタの中で動かなくなるエディタのキーの知らせ（付けたあとの一覧で kickoffFirstOf が entry になるキー。
 * 2 つ続けるキーの 1 つ目が同じエディタのキーも）。まだ読み込んでいないエディタのキーは見ない
 */
export function editorKeyNotesOf(
  entry: KeyEntry,
  keys: readonly KeyCombo[],
  loaded: readonly LoadedEditorKeys[],
  entries: readonly KeyEntry[],
  overrides: KeyOverrides,
  runsInEditor: RunsInEditor = alwaysRuns,
  mac = IS_MAC,
): string[] {
  const after = { ...overrides, [entry.id]: [...keys] };
  const steps = keys.map(firstStepOf);
  return loaded.flatMap(({ list, rows }) =>
    (rows ?? []).flatMap((row) =>
      row.keys
        // 先に絞る（一覧の全部の行で振り分けを見ると重い）: 付けるキーと、1 つ目までが同じキーだけ
        .filter((combo) => steps.some((step) => sameCombo(firstStepOf(combo), step)))
        .filter((combo) => list.places.some((place) => kickoffFirstOf(combo, place, entries, after, runsInEditor)?.id === entry.id))
        .map((combo) => `${list.label}の「${row.title}」（${keyLabel(combo, mac)}。エディタのキー）は、エディタの中ではこちらが先に動くので動かなくなります`),
    ),
  );
}
