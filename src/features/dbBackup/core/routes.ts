// DB の控えのルート（取り決め @shared/dbBackup/contract.ts）
import { dbBackupContract } from "@shared/dbBackup/contract";
import { implement } from "@/foundation/core/http/implement";
import type { BackupKeeper } from "./keeper";

/** keeper が null なのは、控えを取らない起動（メモリの DB） */
export function dbBackupRoutes(keeper: BackupKeeper | null) {
  return implement(dbBackupContract, {
    context: {},
    "GET /api/db-backup": { run: () => ({ notice: keeper?.notice() ?? null }) },
    "POST /api/db-backup/dismiss": { run: () => keeper?.dismiss() },
  });
}
