// 設定の「ゴミ箱と整理」の chat の欄の呼び手（取り決めは @shared/trash/contract.ts。ルートは core/routes/sessions.ts）
import { archiveCleanupContract, orphanSessionsContract, sessionCleanupContract } from "@shared/trash/contract";
import { client } from "@/foundation/ui/api/client";

export const archiveCleanupApi = client(archiveCleanupContract);
export const orphanSessionsApi = client(orphanSessionsContract);
export const sessionCleanupApi = client(sessionCleanupContract);
