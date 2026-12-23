import { errorMessage } from "@shared/foundation/errors";
import { groupSlots, type GroupSlot } from "@shared/projects/groups";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";
import { alert } from "@/foundation/ui/kit/ask";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { projectGroupsApi } from "@/features/projects/ui/api/projectGroups";
import { PROJECT_GROUP_DRAG_TYPE } from "./dragTypes";
import { useProjectGroups } from "./store";

/** 並べ替えの鍵（useReorder は null を「つかんでいない」と読むので、No Project Group は文字で表す） */
type SlotKey = number | "none";
const keyOf = (slot: GroupSlot): SlotKey => slot?.id ?? "none";

/**
 * グループの見出しのドラッグでの並べ替え（No Project Group も入れる。上から下へは相手の後ろ・下から上へは前）。
 * 絞り込みで隠れた見出しも含む並び全体の中で動かす
 */
export function useSlotReorder() {
  const { layout } = useProjectGroups();
  const keys = groupSlots(layout).map(keyOf);
  const reorder = useReorder<SlotKey>({
    keys,
    type: PROJECT_GROUP_DRAG_TYPE,
    axis: "y",
    sideBy: "order",
    onStart: ensureAllRows,
    onMove: (from, to, side) => {
      const order = (moveInList(keys, from, to, side) ?? keys).map((key) => (key === "none" ? null : key));
      projectGroupsApi("PUT /api/project-groups/order", { body: { order } }).catch((e: unknown) => alert("並べ替えられませんでした", errorMessage(e)));
    },
  });
  return {
    /** 見出しに付ける（つかむ所） */
    handle: (slot: GroupSlot) => reorder.handle(keyOf(slot)),
    /** 見出しと中身の入れ物に付ける（入る位置の線・落とす先） */
    itemProps: (slot: GroupSlot) => ({ ...reorder.attrsFor(keyOf(slot)), ...reorder.dropProps(keyOf(slot)) }),
  };
}

export type SlotReorder = ReturnType<typeof useSlotReorder>;
