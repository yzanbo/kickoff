// dbBackup がアプリの根に置く物
import type { AppHost } from "@/foundation/ui/shell/points";
import { DbBackupNotice } from "./DbBackupNotice";

/** DB が壊れている・控えを取れていない知らせ（コアの状態の知らせ（order 110）と重なったら、そちらを上に出す） */
export const dbBackupNoticeHost: AppHost = { id: "dbBackupNotice", windows: "main", order: 105, Host: DbBackupNotice };
