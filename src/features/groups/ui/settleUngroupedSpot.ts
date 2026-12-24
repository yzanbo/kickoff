import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { spotAt } from "./groupOrder";
import { storage } from "./storage";

/**
 * 前の形（前にあるグループの数）で覚えた「No Chat Group」の位置を、いまの並び groupIds のグループの ID に直す（見えている位置は変わらない）。
 * groupsStore が一覧を読むたびに呼ぶ: 数のままグループを消す・作ると位置がずれるので、画面に出る前に直しておく
 */
export function settleUngroupedSpot(projectId: number, groupIds: readonly number[]): void {
  const setting = storage.settings.ungroupedAt(projectId);
  const saved = readSetting(setting);
  if (typeof saved === "number") writeSetting(setting, spotAt(groupIds, saved));
}
