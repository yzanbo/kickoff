// DB の控えの機能のコアの入口
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { StorageApi } from "@/features/storage/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import { BackupKeeper } from "./keeper";
import { dbBackupRoutes } from "./routes";
import { registerBackupStorage } from "./storage/storageSource";

export { rememberReplaced } from "./replaced";

export interface DbBackupDeps {
  /** 使用容量の登録先 */
  storage: StorageApi;
  /** 控えに戻したときに、置き場の中へよけたものを探す */
  trash: Pick<TrashApi, "dirs">;
}

export interface DbBackupEnv {
  /** 控えを取る別スレッドのファイル（@/foundation/core/db/backupWorker。null なら控えを取らない） */
  workerFile: string | null;
}

/** DB の控えを 1 日 1 回取り、壊れている・何日も取れていないことを知らせる（メモリの DB・別スレッドのファイルを渡されない起動では取らない） */
export function createDbBackup(k: Kernel, deps: DbBackupDeps, env: DbBackupEnv): CoreFeature<null> {
  registerBackupStorage(deps.storage, { dataDir: k.paths.dataDir, databaseId: k.paths.databaseId, now: () => k.clock.now(), trashDirs: () => deps.trash.dirs() });
  const file = k.db.location();
  const keeper = file !== null && env.workerFile !== null ? new BackupKeeper(k, { file, workerFile: env.workerFile }) : null;
  // 壊れた DB のページは動かさない（控えから戻す前に、読める所まで失わないように）
  if (keeper) k.reclaim.addHold(() => keeper.damaged());
  return { name: "dbBackup", api: null, routes: [dbBackupRoutes(k, keeper)], start: () => keeper?.start(), stop: () => keeper?.stop() };
}
