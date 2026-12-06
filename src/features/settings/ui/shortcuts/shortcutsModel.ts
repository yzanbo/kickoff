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
import { shortcutRowMatcher } from "@shared/settings/shortcutQuery";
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

/**
 * 絞り込む文に合う行だけのまとまり（名前・効く場所・まとまりの名前にその文を含む行と、そのキーを持つ行。読み方は AI の list_shortcuts と同じ shortcutRowMatcher。
 * 行のないまとまりは出さない。文がなければ groups のまま）
 */
export function filterShortcutGroups(groups: ShortcutGroup[], query: string): ShortcutGroup[] {
  if (query.trim() === "") return groups;
  const match = shortcutRowMatcher(query);
  return groups.flatMap((group) => {
    const rows = group.rows.filter((row) => match({ title: row.entry.title, where: row.where, group: group.label, each_keys: row.labels }));
    return rows.length > 0 ? [{ ...group, rows }] : [];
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
