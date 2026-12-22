// DB の控えの API の呼び手（取り決めは @shared/dbBackup/contract.ts）と、知らせの店
import { dbBackupContract } from "@shared/dbBackup/contract";
import type { DbBackupStatus } from "@shared/dbBackup/types";
import { client } from "@/foundation/ui/api/client";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";

export const dbBackupApi = client(dbBackupContract);

const statusStore = createStore<DbBackupStatus>({
  load: () => dbBackupApi("GET /api/db-backup"),
  reloadOn: { db_backup: true },
});

/** DB の控えの知らせ（この Mac のアプリの外では読まない） */
export const useDbBackupStatus = () => useStore(statusStore, { active: inDesktopApp() });
