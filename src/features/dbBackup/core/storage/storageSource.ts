// DB の控えの類いの使用容量（設定の「ストレージ」）: 毎日の控え・更新前の写し・戻す前のデータベース・引っ越しの控え
import fs from "node:fs";
import path from "node:path";
import { localDateTimeOf } from "@shared/foundation/localDate";
import { MEASURE_COST, measurePlaces, storageRow, type StorageApi, type StorageListing, type StorageSource } from "@/features/storage/core/index";
import { asidePlaces, asideTimeOf, dailyBackups, folderMoveBackups, formerBackups, restoredCopy, updateBackups, type AsidePlaces, type BackupPlaces } from "./places";

type Row = StorageListing["items"][number];

export function registerBackupStorage(storage: StorageApi, places: BackupPlaces): void {
  for (const source of [dailySource(places), updateSource(places), replacedSource(places), folderMoveSource(places)]) storage.register(source);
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

function updateSource(places: BackupPlaces): StorageSource {
  return {
    id: "dbBackup.update",
    kind: "updateBackup",
    cost: MEASURE_COST.quick,
    ...measurePlaces(() => {
      const { copy, unfinished } = updateBackups(places);
      return Object.fromEntries([...(copy === null ? [] : [copy]), ...unfinished].map((file) => [path.basename(file), [file]]));
    }),
    list() {
      const { copy, unfinished } = updateBackups(places);
      return {
        items: [
          ...(copy === null ? [] : [storageRow(path.basename(copy), "更新する前のデータベース", { facts: madeAt(copy) })]),
          ...unfinished.map((file) => storageRow(path.basename(file), "書きかけの写し", { facts: madeAt(file) })),
        ],
      };
    },
  };
}

/** ID のない件の名前（よけたものの ID は日時なので重ならない） */
const RESTORED_COPY = "restored-copy";
const FORMER_BACKUPS = "former-backups";

function replacedSource(places: BackupPlaces): StorageSource {
  return {
    id: "dbBackup.replaced",
    kind: "replaced",
    cost: MEASURE_COST.data,
    ...measurePlaces(() => {
      const copy = restoredCopy(places);
      return {
        ...Object.fromEntries(asidePlaces(places).map((one) => [one.id, [...one.database, ...one.folders]])),
        ...(copy === null ? {} : { [RESTORED_COPY]: [copy] }),
        [FORMER_BACKUPS]: formerBackups(places),
      };
    }),
    list() {
      const copy = restoredCopy(places);
      const former = formerBackups(places);
      const rows: Row[] = asidePlaces(places).map(asideRow);
      if (copy !== null) rows.push(storageRow(RESTORED_COPY, "戻した控えの、新しい形にそろえる前の写し", { facts: madeAt(copy) }));
      if (former.length > 0) rows.push(storageRow(FORMER_BACKUPS, "前のデータベースの毎日の控え", { facts: [`${former.length} 個`] }));
      return { items: rows };
    },
  };
}

function asideRow({ id, database, folders }: AsidePlaces): Row {
  const at = asideTimeOf(id);
  const what = [database.length > 0 ? "データベース" : "", folders.length > 0 ? "ゴミ箱・添付などのファイル" : ""].filter(Boolean).join("と、");
  return storageRow(id, `入れ替える前の${what}`, { facts: at === null ? [] : [`${localDateTimeOf(at)} に入れ替え`] });
}

/** 何回分かあっても 1 件にまとめて出す */
const ALL_MOVES = "all";

function folderMoveSource(places: BackupPlaces): StorageSource {
  return {
    id: "dbBackup.folderMove",
    kind: "folderMove",
    cost: MEASURE_COST.data,
    ...measurePlaces(() => ({ [ALL_MOVES]: folderMoveBackups(places) })),
    list() {
      const count = folderMoveBackups(places).length;
      return { items: count === 0 ? [] : [storageRow(ALL_MOVES, "引っ越す前のデータベースとノートの文", { facts: [`${count} 回分`] })] };
    },
  };
}
