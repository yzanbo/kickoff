import { useEffect } from "react";
import { groupSlots, slotLabel } from "@shared/projects/groups";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/projects/ui/storage";
import { liveGroupFilter, type GroupFilterId } from "@/features/projects/ui/groupFilterModel";
import { useProjectGroups } from "./store";

export type ProjectGroupFilter = ReturnType<typeof useProjectGroupFilter>;

/**
 * プロジェクトのグループでの絞り込み（サイドバーの見出しの「グループ」で選ぶ）。選んだグループのどれかに入っているプロジェクトだけを出す。
 * サイドバーの並び・全プロジェクトの画面・⌘⇧A・プロジェクトの切り替え（⌃Tab など）で、どこからでも同じ値を読む（部品どうしでそろう）
 */
export function useProjectGroupFilter() {
  const { layout } = useProjectGroups();
  const [stored, setStored] = useSetting(storage.settings.groupFilter);
  const selected = liveGroupFilter(stored, layout);
  return {
    /** 選んでいるグループ（null は No Project Group） */
    selected,
    /** 選んでいるグループの名前（見出しの順） */
    names: groupSlots(layout)
      .filter((slot) => selected.includes(slot?.id ?? null))
      .map(slotLabel),
    /** 絞り込んでいるか */
    active: selected.length > 0,
    /** グループを選ぶ・外す */
    toggle: (id: GroupFilterId) => setStored(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]),
    /** 絞り込みを外す（すべて） */
    clear: () => setStored([]),
  };
}

/** グループが 1 つもなくなったら、覚えた絞り込みを空にする（メインのウィンドウだけ。「No Project Group」が残ると、次にグループを作ったとき、そのグループが隠れて始まる） */
export function useGroupFilterCleanup(): void {
  const { layout, loaded } = useProjectGroups();
  const none = loaded && layout.groups.length === 0;
  useEffect(() => {
    if (none && readSetting(storage.settings.groupFilter).length > 0) writeSetting(storage.settings.groupFilter, []);
  }, [none]);
}
