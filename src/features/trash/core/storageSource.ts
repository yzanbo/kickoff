// ゴミ箱の使用容量（設定の「ストレージ」）。中身のファイルは置き場の 1 件ずつ測り、チャットの記録は DB の中なので chat に聞いて足す
import path from "node:path";
import { TRASH_KIND_LABELS } from "@shared/trash/types";
import { addPlace, emptyMeasured, MEASURE_COST, storageRow, type StorageSource } from "@/features/storage/core/index";
import type { StoredTrashItem } from "./db/trash";
import type { TrashService } from "./service";

export interface TrashStorageDeps {
  trashBin: TrashService;
  projectName(id: number): string | null;
}

export function trashStorageSource({ trashBin, projectName }: TrashStorageDeps): StorageSource {
  const folderOf = (item: StoredTrashItem) => path.join(trashBin.placeOf(item), item.id);
  return {
    id: "trash.items",
    kind: "trash",
    cost: MEASURE_COST.data,
    // 置き場そのものも言う（覚え書きに取り込む前のもの・消し残しも、ゴミ箱に数える）
    roots: () => [...trashBin.dirs(), ...trashBin.items.all().map(folderOf)],
    async measure(m) {
      const sum = emptyMeasured();
      const records = await trashBin.recordBytes(m);
      for (const item of trashBin.items.all()) {
        const { bytes, freeable, errors, disk } = await m.folder(folderOf(item));
        const inDb = records.get(item.id) ?? 0;
        // ワークツリーは本体と中身を共有しているので、消すと空く量で数える
        const counted = item.kind === "worktree" ? (freeable ?? bytes) : bytes;
        if (item.kind === "worktree" && freeable === null && bytes > 0) sum.freeable_unknown = true;
        addPlace(sum, { bytes: counted, errors, disk });
        sum.bytes += inDb;
        sum.items[item.id] = { bytes: bytes + inDb, freeable: item.kind === "worktree" && freeable !== null ? freeable + inDb : null, disk };
      }
      for (const dir of trashBin.dirs()) addPlace(sum, await m.folder(dir));
      return sum;
    },
    list: () => ({
      items: trashBin.items.all().map((item) =>
        storageRow(item.id, item.label, {
          facts: [TRASH_KIND_LABELS[item.kind], ...(item.project_id === null ? [] : [projectName(item.project_id)].flatMap((name) => name ?? [])), expiryText(item)],
          blocked: item.purge_started_at === null ? null : "消している途中です。残りは自動で消します",
        }),
      ),
    }),
  };
}

const expiryText = ({ expires_at }: StoredTrashItem) => {
  const at = new Date(expires_at);
  return `${at.getMonth() + 1} 月 ${at.getDate()} 日に消えます`;
};
