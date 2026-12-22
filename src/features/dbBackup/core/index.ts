// DB の控えの機能のコアの入口
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { BackupKeeper } from "./keeper";
import { dbBackupRoutes } from "./routes";

export { rememberReplaced } from "./replaced";

export interface DbBackupEnv {
  /** 控えを取る別スレッドのファイル（@/foundation/core/db/backupWorker。null なら控えを取らない） */
  workerFile: string | null;
}

/** DB の控えを 1 日 1 回取り、壊れている・何日も取れていないことを知らせる（メモリの DB・別スレッドのファイルを渡されない起動では取らない） */
export function createDbBackup(k: Kernel, env: DbBackupEnv): CoreFeature<null> {
  const file = k.db.location();
  const keeper = file !== null && env.workerFile !== null ? new BackupKeeper(k, { file, workerFile: env.workerFile }) : null;
  return { name: "dbBackup", api: null, routes: [dbBackupRoutes(k, keeper)], start: () => keeper?.start(), stop: () => keeper?.stop() };
}
