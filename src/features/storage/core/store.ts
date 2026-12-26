// ストレージの 2 つの表の店（前に測った結果・まとめて消している途中の覚え）
import type { DatabaseSync } from "node:sqlite";
import type { StorageKind, StorageNotice, StorageRemoveHow, StorageSeen } from "@shared/storage/types";
import { col, table } from "@/foundation/core/db/table";
import type { StorageMeasured } from "./sources";

const RESULTS = table("storage_results", { id: col.text(), measured_at: col.time().nullable(), result: col.json<StorageMeasured>().nullable(), failed: col.bool() });

/** 消すものの、いまの様子。waiting = まだ触っていない / trashed = ゴミ箱に入れた（消し始めていない）/ purging = 完全に消し始めた / done = 済んだ・残すと決めた */
export type JobState = "waiting" | "trashed" | "purging" | "done";

export interface StorageJob {
  kind: StorageKind;
  how: StorageRemoveHow;
  options: string[];
  targets: (StorageSeen & { state: JobState })[];
  /** まとめたあとの片付けが残っている登録 */
  cleanups: string[];
}

const JOB = table("storage_job", { id: col.int(), job: col.json<StorageJob>().nullable(), notice: col.json<StorageNotice>().nullable() });

export type StorageStore = ReturnType<typeof createStorageStore>;

export function createStorageStore(db: DatabaseSync) {
  const results = RESULTS.on(db);
  const jobs = JOB.on(db);
  return {
    results: {
      get: (sourceId: string) => results.get(sourceId),
      save(sourceId: string, measuredAt: string, result: StorageMeasured) {
        const row = { measured_at: measuredAt, result, failed: false };
        if (results.get(sourceId)) results.update(sourceId, row);
        else results.insert({ id: sourceId, ...row });
      },
      /** 測れなかった（前の数字は残す） */
      fail(sourceId: string) {
        if (results.get(sourceId)) results.update(sourceId, { failed: true });
        else results.insert({ id: sourceId, failed: true });
      },
      /** 登録のなくなった分（機能を消したあとの残り）を消す */
      keepOnly(sourceIds: readonly string[]) {
        for (const { id } of results.list()) if (!sourceIds.includes(id)) results.remove(id);
      },
    },
    job: () => jobs.get(1)?.job ?? null,
    saveJob: (job: StorageJob | null) => void jobs.update(1, { job }),
    notice: () => jobs.get(1)?.notice ?? null,
    saveNotice: (notice: StorageNotice | null) => void jobs.update(1, { notice }),
  };
}

/** 控えに戻したあとの直し: 控えを取ったときの古い進みと知らせを捨てる */
export function clearStorageJob(db: DatabaseSync): void {
  const store = createStorageStore(db);
  store.saveJob(null);
  store.saveNotice(null);
}
