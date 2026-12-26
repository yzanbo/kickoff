// ストレージの 2 つの表の店（前に測った結果・まとめて消している途中の覚え）
import type { DatabaseSync } from "node:sqlite";
import type { StorageKind, StorageNotice, StorageRemoveHow, StorageSeen } from "@shared/storage/types";
import { col, table } from "@/foundation/core/db/table";
import { errorMessage } from "@shared/foundation/errors";
import type { Log } from "@/foundation/core/kernel";
import type { StorageMeasured, StorageRemoveOutcome } from "./sources";

const RESULTS = table("storage_results", { id: col.text(), measured_at: col.time().nullable(), result: col.json<StorageMeasured>().nullable(), failed: col.bool() });

/** 消すものの、いまの様子。waiting = まだ触っていない / trashed = ゴミ箱に入れた / purging = ゴミ箱を通さずに、完全に消し始めた / done = 済んだ・残すと決めた */
export type JobState = "waiting" | "trashed" | "purging" | "done";

export interface JobTarget extends StorageSeen {
  state: JobState;
  /** ゴミ箱に入れたなら、その行の ID（途中で終わったあと、消し始めたかをゴミ箱に聞く） */
  trash_id: string | null;
  /** 済んだ結果（途中で終わっても、残した理由を伝えるため） */
  outcome: StorageRemoveOutcome | null;
}

export interface StorageJob {
  kind: StorageKind;
  how: StorageRemoveHow;
  options: string[];
  targets: JobTarget[];
  /** まとめたあとの片付けが残っている登録 */
  cleanups: string[];
}

/** 保存する知らせ。unannounced = まだ画面の隅で知らせていない（⌘Q で待つ間は、だれも見ていない） */
export type StoredNotice = StorageNotice & { unannounced?: true };

const JOB = table("storage_job", { id: col.int(), job: col.json<StorageJob>().nullable(), notice: col.json<StoredNotice>().nullable() });

export type StorageStore = ReturnType<typeof createStorageStore>;

export function createStorageStore(db: DatabaseSync, log: Pick<Log, "warn"> = console) {
  const results = RESULTS.on(db);
  const jobs = JOB.on(db);
  /** 書けなかった知らせ（undefined = 表のとおり） */
  let unsaved: StoredNotice | null | undefined;
  /**
   * ディスクがいっぱいでも、消すのは続ける（空きを作るために消していることが多い）。書けないと、途中で終わったあとの知らせが古くなるだけ
   */
  const write = (row: { job?: StorageJob | null; notice?: StoredNotice | null }): boolean => {
    try {
      jobs.update(1, row);
      return true;
    } catch (e) {
      log.warn(`まとめて消している様子を保存できませんでした: ${errorMessage(e)}`);
      return false;
    }
  };
  const stored = (): StoredNotice | null => (unsaved === undefined ? (jobs.get(1)?.notice ?? null) : unsaved);
  const saveNotice = (notice: StoredNotice | null): void => {
    unsaved = write({ notice }) ? undefined : notice;
  };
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
    job(): StorageJob | null {
      const job = jobs.get(1)?.job;
      // 項目の足りない古い形も読む（読めないと、起動のたびに残りを調べる所で止まる）
      return job ? { ...job, cleanups: job.cleanups ?? [], targets: job.targets.map((t) => ({ ...t, trash_id: t.trash_id ?? null, outcome: t.outcome ?? null })) } : null;
    },
    saveJob: (job: StorageJob | null) => void write({ job }),
    notice(): StorageNotice | null {
      const notice = stored();
      return notice && { text: notice.text, details: notice.details };
    },
    saveNotice,
    /** 1 回だけ、画面の隅で知らせる文（もう知らせた・なければ null） */
    announce(): string | null {
      const notice = stored();
      if (!notice?.unannounced) return null;
      saveNotice({ text: notice.text, details: notice.details });
      return notice.text;
    },
  };
}

/** 控えに戻したあとの直し: 控えを取ったときの古い進みと知らせを捨てる */
export function clearStorageJob(db: DatabaseSync): void {
  const store = createStorageStore(db);
  store.saveJob(null);
  store.saveNotice(null);
}
