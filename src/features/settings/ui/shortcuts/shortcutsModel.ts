// ショートカットの一覧の計算: まとまりごとの行（効く場所・キーのチップ・既定から変えたか）と、名前・キーでの絞り込み。部品は ShortcutSettings
import {
  currentKeysOf,
  defaultKeysOf,
  isChangeable,
  keyChipsOf,
  keyLabel,
  sameKeyList,
  shadowNotesOf,
  whereOf,
  type Command,
  type FixedKey,
  type KeyChip,
  type KeyEntry,
  type KeyOverrides,
  type LocalKey,
} from "@/foundation/ui/commands";
import { shortcutRowHits, type ShortcutSearchTarget, type TextMarks } from "@shared/settings/shortcutQuery";
import type { ShortcutReportRow } from "@shared/settings/shortcuts";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { SHORTCUT_CATEGORIES, SHORTCUT_CATEGORY_LABELS, SHORTCUT_LAYOUT, type ShortcutCategory } from "./layout";

/** 一覧の 1 行（changeable は利用者が変えられるか。変えられないキーの行は見るだけ） */
export type ShortcutRow = {
  /** 効く場所（バッジ） */
  where: string;
  /** 既定のキーから変えている */
  changed: boolean;
  /** いまのキー（書いた順。なければ空 = 「なし」） */
  chips: KeyChip[];
  /** いまのキーの表示を 1 つずつ（書いた順。1〜9 をまとめた項目も 1 つずつ。キーで絞るときに比べる） */
  labels: string[];
  /** いつも出す知らせ（エディタの中ではエディタの操作になるキー。shadowNotesOf） */
  notes: readonly string[];
} & ({ changeable: true; entry: Command | LocalKey } | { changeable: false; entry: FixedKey });

export interface ShortcutGroup {
  category: ShortcutCategory;
  label: string;
  rows: ShortcutRow[];
}

/** 一覧の 1 行（entries はキーの登録の一覧の全部。いつも出す知らせを、ほかの項目のキーから作る） */
export function rowOf(entry: KeyEntry, overrides: KeyOverrides, mac = IS_MAC, entries: readonly KeyEntry[] = []): ShortcutRow {
  const keys = currentKeysOf(entry, overrides);
  const shown = { where: whereOf(entry), chips: keyChipsOf(entry, keys, mac), labels: keys.map((combo) => keyLabel(combo, mac)), notes: shadowNotesOf(entry, entries, overrides, mac) };
  // 変えられないキーは変えた値を見ない（currentKeysOf）ので、変えたことにもならない
  return isChangeable(entry) ? { ...shown, entry, changeable: true, changed: !sameKeyList(keys, defaultKeysOf(entry)) } : { ...shown, entry, changeable: false, changed: false };
}

/**
 * まとまりごとの全部の行（まとまりの順と、まとまりの中の並びは layout.ts。変えられないキーはまとまりの下に寄せる。行のないまとまりは出さない）。
 * 絞り込みと分けて作り、探す欄に打つたびに行を作り直さない（変えたキーが変わったときだけ）
 */
export function allShortcutGroups(entries: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): ShortcutGroup[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return SHORTCUT_CATEGORIES.flatMap((category) => {
    const rows = SHORTCUT_LAYOUT[category].flatMap((id) => {
      const entry = byId.get(id);
      return entry ? [rowOf(entry, overrides, mac, entries)] : [];
    });
    const ordered = [...rows.filter((row) => row.changeable), ...rows.filter((row) => !row.changeable)];
    return ordered.length > 0 ? [{ category, label: SHORTCUT_CATEGORY_LABELS[category], rows: ordered }] : [];
  });
}

/** 絞り込みで合った所（名前・効く場所の見つかった所と、合ったキーのチップの番号 → チップの文字の見つかった所） */
export interface RowFound {
  title: TextMarks;
  where: TextMarks;
  chips: ReadonlyMap<number, TextMarks>;
}

/** 絞り込んだまとまり（labelMarks はまとまりの名前の見つかった所。found は文がなければ null） */
export interface FoundGroup {
  category: ShortcutCategory;
  label: string;
  labelMarks: TextMarks;
  rows: { row: ShortcutRow; found: RowFound | null }[];
}

/**
 * 絞り込む文に合う行だけのまとまりと、合った所（名前・効く場所・まとまりの名前にその文を含む行と、そのキーを持つ行。読み方は AI の list_shortcuts と同じ shortcutRowHits。
 * target で名前だけ・キーだけに絞る。行のないまとまりは出さない。文がなければ全部の行を印なしで（行は作り直さない）
 */
export function filterShortcutGroups(groups: ShortcutGroup[], query: string, target: ShortcutSearchTarget = "all", mac = IS_MAC): FoundGroup[] {
  if (query.trim() === "") return groups.map((group) => ({ ...group, labelMarks: [], rows: group.rows.map((row) => ({ row, found: null })) }));
  const hits = shortcutRowHits(query, target);
  return groups.flatMap((group) => {
    const matched = group.rows.flatMap((row) => {
      const hit = hits({ title: row.entry.title, where: row.where, group: group.label, each_keys: row.labels });
      return hit ? [{ row, hit }] : [];
    });
    const first = matched.at(0);
    if (!first) return [];
    const rows = matched.map(({ row, hit }) => {
      // キー 1 つのチップは、そのキーの表示の合った部分に印を付ける。1〜9 をまとめたチップ（⌃1〜⌃9）は表示が違うので、どれかが合えばチップの文字全部
      const marksByLabel = new Map(row.labels.map((label, i) => [label, hit.keys.at(i) ?? []]));
      const chips = new Map(
        row.chips.flatMap((chip, i): [number, TextMarks][] => {
          const marks = chip.keys.map((combo) => marksByLabel.get(keyLabel(combo, mac)) ?? []).find((m) => m.length > 0);
          if (!marks) return [];
          return [[i, chip.keys.length === 1 ? marks : [[0, chip.label.length]]]];
        }),
      );
      return { row, found: { title: hit.title, where: hit.where, chips } };
    });
    // まとまりの名前の見つかった所は、どの行でも同じ
    return [{ category: group.category, label: group.label, labelMarks: first.hit.group, rows }];
  });
}

/** コアに知らせる一覧（AI の list_shortcuts が読む。並びと絞り込みの読み方は設定の欄と同じ） */
export function shortcutReportRows(entries: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): ShortcutReportRow[] {
  return allShortcutGroups(entries, overrides, mac).flatMap((group) =>
    group.rows.map((row) => ({
      group: group.label,
      title: row.entry.title,
      where: row.where,
      keys: row.chips.map((chip) => chip.label),
      each_keys: row.labels,
      default_keys: row.changed ? keyChipsOf(row.entry, defaultKeysOf(row.entry), mac).map((chip) => chip.label) : [],
      changed: row.changed,
      changeable: row.changeable,
    })),
  );
}

/** ほかのアプリの上でも効くキーのまとまりの名前と、その行の効く場所（キーの登録の一覧のまとまりの下に別に並べる） */
export const GLOBAL_KEYS_LABEL = "ほかのアプリの上でも効くキー";
export const GLOBAL_KEYS_WHERE = "ほかのアプリの上でも";

/** ほかのアプリの上でも効くキーの持ち主が渡すもの（GlobalKeyRowDef の計算に使う所。S はアプリの設定） */
interface GlobalKeySource<S> {
  title: string;
  keyLabels(settings: S): readonly string[];
  defaultKeyLabels(): readonly string[];
}

/** ほかのアプリの上でも効くキーの 1 行（def は持ち主の機能が入れた行。labels はいまのキーの表示） */
export interface GlobalKeyRow<D> {
  def: D;
  labels: readonly string[];
  found: { title: TextMarks; where: TextMarks } | null;
}

/** 絞り込んだ、ほかのアプリの上でも効くキーのまとまり（labelMarks はまとまりの名前の見つかった所） */
export interface GlobalKeyGroupView<D> {
  labelMarks: TextMarks;
  rows: GlobalKeyRow<D>[];
}

/**
 * ほかのアプリの上でも効くキーのまとまり（絞り込みは一覧と同じ shortcutRowHits。合う行がなければ null）。
 * settings は届く前なら null（キーが分からないので、キーでは合わない）
 */
export function globalKeyGroup<S, D extends GlobalKeySource<S>>(
  defs: readonly D[],
  settings: S | null,
  query: string,
  target: ShortcutSearchTarget = "all",
): GlobalKeyGroupView<D> | null {
  const hits = shortcutRowHits(query, target);
  const blank = query.trim() === "";
  let labelMarks: TextMarks = [];
  const rows = defs.flatMap((def) => {
    const labels = settings === null ? [] : def.keyLabels(settings);
    const hit = hits({ title: def.title, where: GLOBAL_KEYS_WHERE, group: GLOBAL_KEYS_LABEL, each_keys: [...labels] });
    if (!hit) return [];
    labelMarks = hit.group;
    return [{ def, labels, found: blank ? null : { title: hit.title, where: hit.where } }];
  });
  return rows.length > 0 ? { labelMarks, rows } : null;
}

/** ほかのアプリの上でも効くキーの、コアに知らせる行（AI の list_shortcuts。変えられ、既定と違えば changed） */
export function globalKeyReportRows<S>(defs: readonly GlobalKeySource<S>[], settings: S): ShortcutReportRow[] {
  return defs.map((def) => {
    const keys = [...def.keyLabels(settings)];
    const defaults = [...def.defaultKeyLabels()];
    const changed = keys.join(" ") !== defaults.join(" ");
    return { group: GLOBAL_KEYS_LABEL, title: def.title, where: GLOBAL_KEYS_WHERE, keys, each_keys: keys, default_keys: changed ? defaults : [], changed, changeable: true };
  });
}
