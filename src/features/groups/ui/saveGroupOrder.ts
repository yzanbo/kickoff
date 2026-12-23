import { readSetting, writeSettingAfter } from "@/foundation/ui/storage";
import { groupsApi } from "./api/groups";
import type { GroupMove } from "./groupOrder";
import { storage } from "./storage";

/**
 * グループの並べ替えを保存する（グループの並びは DB、「No Chat Group」の位置は画面に覚える。位置は、並びを保存できてから書く。writeSettingAfter）。
 * 「No Chat Group」の位置が変わらないときも、落としたときの値を渡す（前の並べ替えの答えがあとから位置を変えても、この並べ替えで見えていた位置になるように）。
 * 失敗は投げる（ボードの列はその場に理由を、ほかはお知らせを出すので、呼ぶ側が知らせる）
 */
export function saveGroupOrder(projectId: number, { ids, ungroupedAt }: GroupMove): Promise<void> {
  const at = storage.settings.ungroupedAt(projectId);
  return writeSettingAfter(at, ungroupedAt ?? readSetting(at), async () => {
    if (ids) await groupsApi.reorderGroups(projectId, ids);
  });
}
