// DB の控えのルート（取り決め @shared/dbBackup/contract.ts）
import { dbBackupContract } from "@shared/dbBackup/contract";
import { implement } from "@/foundation/core/http/implement";
import type { Kernel } from "@/foundation/core/kernel";
import type { BackupKeeper } from "./keeper";
import { clearReplaced, readReplaced } from "./replaced";

/** keeper が null なのは、控えを取らない起動（メモリの DB）。入れ替えたあとの知らせを先に出し、閉じたら控えの様子の知らせに替わる */
export function dbBackupRoutes(k: Pick<Kernel, "db" | "bus">, keeper: BackupKeeper | null) {
  return implement(dbBackupContract, {
    context: {},
    "GET /api/db-backup": { run: () => ({ notice: readReplaced(k.db) ?? keeper?.notice() ?? null }) },
    "POST /api/db-backup/dismiss": {
      run: () => {
        if (!readReplaced(k.db)) return keeper?.dismiss();
        clearReplaced(k.db);
        k.bus.publish({ type: "db_backup" });
      },
    },
  });
}
