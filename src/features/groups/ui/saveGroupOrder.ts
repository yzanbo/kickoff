import { writeSetting } from "@/foundation/ui/storage";
import { groupsApi } from "./api/groups";
import type { GroupMove } from "./groupOrder";
import { storage } from "./storage";

/**
 * グループの並べ替えを保存する（グループの並びは DB、「No Chat Group」の位置は画面に覚える。変わった方だけ書く）。
 * 失敗は投げる（ボードの列はその場に理由を、ほかはお知らせを出すので、呼ぶ側が知らせる）
 */
export async function saveGroupOrder(projectId: number, { ids, ungroupedAt }: GroupMove): Promise<void> {
  if (ungroupedAt !== null) writeSetting(storage.settings.ungroupedAt(projectId), ungroupedAt);
  if (ids) await groupsApi.reorderGroups(projectId, ids);
}
