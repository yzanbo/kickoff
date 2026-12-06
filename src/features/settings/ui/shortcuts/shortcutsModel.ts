// ショートカットの一覧の計算: まとまりごとの行（効く場所・キーのチップ・既定から変えたか）と、名前・キーでの絞り込み。部品は ShortcutSettings
import { currentKeysOf, defaultKeysOf, isChangeable, keyChipsOf, keyLabel, sameCombo, shadowNotesOf, whereOf, type KeyChip, type KeyCombo, type KeyEntry, type KeyOverrides } from "@/foundation/ui/commands";
import { shortcutQueryMatcher } from "@shared/settings/shortcutQuery";
import type { ShortcutReportRow } from "@shared/settings/shortcuts";
import { IS_MAC } from "@/foundation/ui/lib/keys";
import { SHORTCUT_CATEGORIES, SHORTCUT_CATEGORY_LABELS, SHORTCUT_LAYOUT, type ShortcutCategory } from "./layout";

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
  /** いつも出す知らせ（エディタの中ではエディタの操作になるキー。shadowNotesOf） */
  notes: readonly string[];
}

export interface ShortcutGroup {
  category: ShortcutCategory;
  label: string;
  rows: ShortcutRow[];
}

/** 2 つのキーの並びが同じか（書いた順・大文字小文字だけの違いは同じ） */
export const sameKeyList = (a: readonly KeyCombo[], b: readonly KeyCombo[]): boolean => a.length === b.length && a.every((combo, i) => sameCombo(combo, b.at(i) ?? ""));

/** 一覧の 1 行（entries はキーの登録の一覧の全部。いつも出す知らせを、ほかの項目のキーから作る） */
export function rowOf(entry: KeyEntry, overrides: KeyOverrides, mac = IS_MAC, entries: readonly KeyEntry[] = []): ShortcutRow {
  const keys = currentKeysOf(entry, overrides);
  const changeable = isChangeable(entry);
  const changed = changeable && !sameKeyList(keys, defaultKeysOf(entry));
  return { entry, where: whereOf(entry), changeable, changed, chips: keyChipsOf(entry, keys, mac), notes: shadowNotesOf(entry, entries, overrides, mac) };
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
      return entry ? [rowOf(entry, overrides, mac, entries)] : [];
    });
    const ordered = [...rows.filter((row) => row.changeable), ...rows.filter((row) => !row.changeable)];
    const shown = ordered.filter((row) => match(row, label));
    return shown.length > 0 ? [{ category, label, rows: shown }] : [];
  });
}

/** 絞り込みの文に合う行か（名前・効く場所・まとまりの名前を含む、またはそのキーを持つ。読み方は AI の list_shortcuts と同じ shortcutQueryMatcher） */
function queryMatcher(query: string, mac: boolean): (row: ShortcutRow, category: string) => boolean {
  const match = shortcutQueryMatcher(query);
  return (row, category) => match([row.entry.title, row.where, category], row.chips.flatMap((chip) => chip.keys.map((combo) => keyLabel(combo, mac))));
}

/** コアに知らせる一覧（AI の list_shortcuts が読む。並びと絞り込みの読み方は設定の欄と同じ） */
export function shortcutReportRows(entries: readonly KeyEntry[], overrides: KeyOverrides, mac = IS_MAC): ShortcutReportRow[] {
  return shortcutGroups(entries, overrides, "", mac).flatMap((group) =>
    group.rows.map((row) => ({
      group: group.label,
      title: row.entry.title,
      where: row.where,
      keys: row.chips.map((chip) => chip.label),
      each_keys: row.chips.flatMap((chip) => chip.keys.map((combo) => keyLabel(combo, mac))),
      default_keys: row.changed ? keyChipsOf(row.entry, defaultKeysOf(row.entry), mac).map((chip) => chip.label) : [],
      changed: row.changed,
      changeable: row.changeable,
    })),
  );
}
