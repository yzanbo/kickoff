// 全 DB の画面を AI の get_user_view に説明する（userView の userViewAllViews に出す）: 右の DB クライアントの前のタブ（ツールパネルの DB と同じ説明。
// AI に見せない接続は名前もテーブルも出さない = databaseDescriber）
import type { UserViewTab } from "@shared/userView/types";
import { readSetting } from "@/foundation/ui/storage";
import type { UserViewAllViewDescriber } from "@/features/userView/ui";
import { storage } from "@/features/database/ui/storage";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { parseAllDbSelected } from "@/features/database/ui/state/allDbSelection";
import { databaseDescriber } from "@/features/database/ui/client/viewDescriber";

/** 説明（開いていなければ null = 一覧） */
export function describeAllDb(): UserViewTab | null {
  const s = parseAllDbSelected(readSetting(storage.settings.allSelected));
  return s ? databaseDescriber.describe({ projectId: s.projectId, surface: dbSurfaceKey({ kind: "all", projectId: s.projectId }) }) : null;
}

export const allDbUserView: UserViewAllViewDescriber = { id: "db", describe: describeAllDb };
