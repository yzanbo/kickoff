// DB の控えの取り決め（ルートは src/features/dbBackup/core/routes.ts）。この Mac の画面だけ（端末には開かない）
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { DbBackupStatus } from "./types";

export const dbBackupContract = {
  "GET /api/db-backup": route<never, DbBackupStatus>(),
  /** いま出ている知らせを閉じる（直っていなければ、1 日たつとまた出る） */
  "POST /api/db-backup/dismiss": empty<never>(),
} as const satisfies Contract;
