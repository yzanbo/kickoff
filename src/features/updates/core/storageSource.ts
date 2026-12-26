// 画面と更新のキャッシュの使用容量（設定の「ストレージ」の「キャッシュ」）
import path from "node:path";
import { listMeasured, MEASURE_COST, measurePlaces, type StorageSource } from "@/features/storage/core/index";

export const updatesStorageSource = (dataDir: string, updaterCache: string | null): StorageSource => ({
  id: "updates.cache",
  kind: "caches",
  cost: MEASURE_COST.data,
  ...measurePlaces(() => ({ page: ["Cache", "Code Cache"].map((name) => path.join(dataDir, name)), updater: updaterCache === null ? [] : [updaterCache] })),
  ...listMeasured({ page: "画面のキャッシュ", updater: "更新のファイル" }),
});
