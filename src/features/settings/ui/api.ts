// 設定の機能の API の呼び手（取り決めは @shared/settings/contract.ts。コアのルートは core/routes/shortcuts.ts）
import { shortcutsContract } from "@shared/settings/contract";
import { client } from "@/foundation/ui/api/client";

export const shortcutsApi = client(shortcutsContract);
