import { hiddenItemsOf, toggleHiddenItem } from "@/foundation/ui/lib/hiddenItems";
import type { SettingValue } from "@/foundation/ui/storage";
import { headShownField, type HeadShownField } from "@/features/chatList/ui";
import { storage } from "@/features/chatPanel/ui/storage";

// タブに出す項目（タブの列の「表示」のメニューの「タブに出す項目」で、項目ごとに出す・隠すを選ぶ）。
// 覚えるのは隠した項目だけ（panel:tab-hidden。すべてのパネルで共通）。名前・種類のバッジ（ノート・サブ・子）はいつも出す

export const TAB_FIELDS = ["state", "children", "pin", "group", "worktree"] as const;
export type TabField = (typeof TAB_FIELDS)[number];

export const TAB_FIELD_LABELS: Record<TabField, string> = {
  state: "状態",
  children: "子チャット",
  pin: "ピン留め",
  group: "グループ",
  worktree: "作業場所（ブランチ）",
};

/**
 * タスクの番号と状態（名前の一部なので、表示のメニューの項目にはせず、いつも出す）。タスクのまとまりの中のタブだけは、
 * まとまりのチップと重なるので出さない（chatList の headShownField のタスク。ChatTabStrip がそのまとまりのタブに渡す show が false を返す）
 */
export const TASK_LABEL_FIELD = "task" satisfies HeadShownField;

/** タブのまとめ方（なし / グループ別 / 作業場所別 / タスク別） */
export type TabGrouping = SettingValue<typeof storage.settings.tabGrouping.shape>;
/** タブのまとめ方の選択肢（メニューの順） */
export const TAB_GROUPINGS = storage.settings.tabGrouping.shape.choices;

/**
 * まとめ方で、設定にかかわらずどのまとまりのタブにも出さない項目（まとまりのチップに出る項目 headShownField のうちタブの項目のもの:
 * グループ別ならグループ・作業場所別なら作業場所）。タスクの番号と状態はここでは隠さない（アーカイブ済みなどほかのまとまりのタブには出し、タスクのまとまりの中だけ出さない）。
 * 隠すのは表示だけで、保存した選び方は変えない（別のまとめ方にすれば、選んだとおりに出る）
 */
export function groupedTabField(grouping: TabGrouping): TabField | null {
  const field = headShownField(grouping);
  return field === "group" || field === "worktree" ? field : null;
}

/** タブにその項目を出すか（隠した項目と、まとめ方で隠す項目は出さない） */
export function tabFieldShown(field: TabField, saved: readonly string[], grouping: TabGrouping): boolean {
  return field !== groupedTabField(grouping) && !hiddenTabFields(saved).has(field);
}

export const hiddenTabFields = (saved: readonly string[]): ReadonlySet<TabField> => hiddenItemsOf(TAB_FIELDS, saved);
export const toggleTabField = (saved: readonly string[], field: TabField): TabField[] => toggleHiddenItem(TAB_FIELDS, saved, field);
