import { readSetting, writeSettingAfter } from "@/foundation/ui/storage";
import { groupsApi } from "./api/groups";
import { runWithAlert, type RunGroupAction } from "./groupDialogs";
import type { GroupMove } from "./groupOrder";
import { storage } from "./storage";
import { groupsStore } from "./stores/groups";

/**
 * グループの並び ids をコアに頼み、保存できたら終わる。答えの前に、サーバーの知らせで画面の並びが ids になったら、そこで終わる
 * （知らせは答えより先に届くので、答えを待つと、並びだけが変わって「No Chat Group」の位置が前のままの画面が一瞬出る）
 */
async function reorderGroups(projectId: number, ids: number[]): Promise<void> {
  let stop = () => {};
  const shown = new Promise<void>((resolve) => {
    stop = groupsStore.subscribe(projectId, () => {
      const groups = groupsStore.get(projectId).data;
      if (groups?.length === ids.length && groups.every((g, i) => g.id === ids[i])) resolve();
    });
  });
  try {
    await Promise.race([groupsApi.reorderGroups(projectId, ids), shown]);
  } finally {
    stop();
  }
}

/**
 * グループの並べ替えを保存する（グループの並びは DB、「No Chat Group」の位置は画面に覚える。位置は、並びを保存できてから書く。writeSettingAfter）。
 * 「No Chat Group」の位置が変わらないときも、落としたときの値を渡す（前の並べ替えの答えがあとから位置を変えても、この並べ替えで見えていた位置になるように）。
 * 失敗は run で知らせる（省けばお知らせのダイアログ。ボードの列は、その場に理由を出す）。投げない
 */
export function saveGroupOrder(projectId: number, { ids, spot }: GroupMove, run: RunGroupAction = runWithAlert): void {
  const at = storage.settings.ungroupedAt(projectId);
  const save = () =>
    writeSettingAfter(at, spot ?? readSetting(at), async () => {
      if (ids) await reorderGroups(projectId, ids);
    });
  run(save, "チャットのグループを並べ替えられませんでした");
}
