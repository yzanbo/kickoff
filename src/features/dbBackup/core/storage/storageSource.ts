// DB の控えの類いの使用容量（設定の「ストレージ」）: 毎日の控え・更新前の写し・戻す前のデータベース・引っ越しの控え
import fs from "node:fs";
import path from "node:path";
import { localDateTimeOf } from "@shared/foundation/localDate";
import { MEASURE_COST, measurePlaces, storageRow, type StorageApi, type StorageListing, type StorageSource } from "@/features/storage/core/index";
import { asidePlaces, asideTimeOf, dailyBackups, folderMoveBackups, formerBackups, restoredCopy, updateBackups, type AsidePlaces, type BackupPlaces } from "./places";
import {
  asidePlan,
  FORMER_BACKUPS,
  folderMoveNotes,
  folderMovePlan,
  removeFolderMove,
  removeReplaced,
  removeUpdate,
  replacedNotes,
  RESTORED_COPY,
  rowOfPlan,
  updateNotes,
  updatePlan,
  type BackupRemovalDeps,
} from "./removal";

type Row = StorageListing["items"][number];

export function registerBackupStorage(storage: StorageApi, deps: BackupRemovalDeps): void {
  for (const source of [dailySource(deps), updateSource(deps), replacedSource(deps), folderMoveSource(deps)]) storage.register(source);
}

const madeAt = (file: string): string[] => {
  const st = fs.statSync(file, { throwIfNoEntry: false });
  return st ? [`${localDateTimeOf(st.mtime)} に作成`] : [];
};

function dailySource(places: BackupPlaces): StorageSource {
  return {
    id: "dbBackup.daily",
    kind: "backups",
    cost: MEASURE_COST.quick,
    ...measurePlaces(() => Object.fromEntries(dailyBackups(places).map(({ file }) => [path.basename(file), [file]]))),
    list: () => ({ items: dailyBackups(places).map(({ file, at }) => storageRow(path.basename(file), `${localDateTimeOf(new Date(at))} の控え`)) }),
  };
}

function updateSource(deps: BackupRemovalDeps): StorageSource {
  const files = () => {
    const { copy, unfinished } = updateBackups(deps);
    return { copy, all: [...(copy === null ? [] : [copy]), ...unfinished] };
  };
  return {
    id: "dbBackup.update",
    kind: "updateBackup",
    cost: MEASURE_COST.quick,
    ...measurePlaces(() => Object.fromEntries(files().all.map((file) => [path.basename(file), [file]]))),
    list() {
      const { copy, all } = files();
      return {
        items: all.map((file) => {
          const id = path.basename(file);
          return storageRow(id, file === copy ? "更新する前のデータベース" : "書きかけの写し", { facts: madeAt(file), blocked: rowOfPlan(updatePlan(deps, id)).blocked });
        }),
      };
    },
    check: (ids) => ({ notes: updateNotes(deps, ids) }),
    remove: (id, _how, { onPurging }) => removeUpdate(deps, id, onPurging),
  };
}

function replacedSource(deps: BackupRemovalDeps): StorageSource {
  return {
    id: "dbBackup.replaced",
    kind: "replaced",
    cost: MEASURE_COST.data,
    ...measurePlaces(() => {
      const copy = restoredCopy(deps);
      return {
        ...Object.fromEntries(asidePlaces(deps).map((one) => [one.id, [...one.database, ...one.folders]])),
        ...(copy === null ? {} : { [RESTORED_COPY]: [copy] }),
        [FORMER_BACKUPS]: formerBackups(deps),
      };
    }),
    list() {
      const copy = restoredCopy(deps);
      const former = formerBackups(deps);
      const fixing = deps.fixing();
      const rows: Row[] = asidePlaces(deps).map((one) => asideRow(one, fixing));
      if (copy !== null) rows.push(storageRow(RESTORED_COPY, "戻した控えの、新しい形にそろえる前の写し", { facts: madeAt(copy) }));
      if (former.length > 0) rows.push(storageRow(FORMER_BACKUPS, "前のデータベースの毎日の控え", { facts: [`${former.length} 個`] }));
      return { items: rows };
    },
    check: (ids) => ({ notes: replacedNotes(deps, ids) }),
    remove: (id, _how, { onPurging }) => removeReplaced(deps, id, onPurging),
  };
}

function asideRow(one: AsidePlaces, fixing: string | null): Row {
  const { id, database, folders } = one;
  const at = asideTimeOf(id);
  const { blocked, fact } = rowOfPlan(asidePlan(one, fixing));
  const what = [database.length > 0 ? "データベース" : "", folders.length > 0 ? "ゴミ箱・添付などのファイル" : ""].filter(Boolean).join("と、");
  return storageRow(id, `入れ替える前の${what}`, { facts: [...(at === null ? [] : [`${localDateTimeOf(at)} に入れ替え`]), ...fact], blocked });
}

/** 何回分かあっても 1 件にまとめて出す */
const ALL_MOVES = "all";

function folderMoveSource(deps: BackupRemovalDeps): StorageSource {
  return {
    id: "dbBackup.folderMove",
    kind: "folderMove",
    cost: MEASURE_COST.data,
    ...measurePlaces(() => ({ [ALL_MOVES]: folderMoveBackups(deps) })),
    list() {
      const count = folderMoveBackups(deps).length;
      if (count === 0) return { items: [] };
      const { blocked, fact } = rowOfPlan(folderMovePlan(deps));
      return { items: [storageRow(ALL_MOVES, "引っ越す前のデータベースとノートの文", { facts: [`${count} 回分`, ...fact], blocked })] };
    },
    check: () => ({ notes: folderMoveNotes() }),
    remove: (_id, _how, { onPurging }) => removeFolderMove(deps, onPurging),
  };
}
