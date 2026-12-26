// ゴミ箱の使用容量（設定の「ストレージ」）。中身のファイルは置き場の 1 件ずつ測り、チャットの記録は DB の中なので chat に聞いて足す
import path from "node:path";
import { purgeNotes } from "@shared/trash/purgeNotes";
import { TRASH_KEPT_REASON_LABELS, TRASH_KIND_LABELS } from "@shared/trash/types";
import { addPlace, emptyMeasured, MEASURE_COST, storageRow, type StorageSource } from "@/features/storage/core/index";
import type { StoredTrashItem } from "./db/trash";
import { purgeForStorage } from "./purgeForStorage";
import type { TrashService } from "./service";

export interface TrashStorageDeps {
  trashBin: TrashService;
  projectName(id: number): string | null;
}

/** 見出しの「すべて選ぶ」で空にできるように、全部を 1 つのまとまりで出す */
const ALL = "all";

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
    list() {
      const items = trashBin.items.all().map((item) =>
        storageRow(item.id, item.label, {
          facts: [TRASH_KIND_LABELS[item.kind], ...(item.project_id === null ? [] : [projectName(item.project_id)].flatMap((name) => name ?? [])), expiryText(item)],
          group: ALL,
          blocked: item.purge_started_at === null ? null : "消している途中です。残りは自動で消します",
        }),
      );
      return { groups: items.length === 0 ? [] : [{ id: ALL, label: "ゴミ箱に入っているもの", select_all: true }], items };
    },
    check(ids) {
      const items = ids.flatMap((id) => trashBin.items.get(id) ?? []);
      const nested = items.reduce((sum, item) => sum + trashBin.nestedChats(item), 0);
      return { notes: purgeNotes(items.map((i) => i.kind), nested).map((text) => ({ tone: "info", text, items: [] })) };
    },
    remove: (id, _how, { onPurging }) => purgeForStorage(trashBin, id, onPurging),
    // チャットを消すたびに、残ったファイルの控えの全部を見直さない
    holdCleanup: () => trashBin.holdChatCleanup(),
    affects: ["aiTools", "uploads", "snapshots", "database"],
  };
}

const expiryText = ({ expires_at, kept_reason }: StoredTrashItem) => {
  if (kept_reason !== null) return `まだ消せていません（${TRASH_KEPT_REASON_LABELS[kept_reason]}）`;
  const at = new Date(expires_at);
  return `${at.getMonth() + 1} 月 ${at.getDate()} 日に消えます`;
};
