// 埋め込みブラウザの使用容量（設定の「ストレージ」の「キャッシュ」）。ログイン（Cookie など）は同じフォルダのほかの所にあり、キャッシュに数えない
import path from "node:path";
import { BROWSER_PARTITION_FOLDER } from "@shared/browser/partition";
import { listMeasured, MEASURE_COST, measurePlaces, type StorageSource } from "@/features/storage/core/index";

export const browserStorageSource = (dataDir: string): StorageSource => ({
  id: "browser.cache",
  kind: "caches",
  cost: MEASURE_COST.data,
  ...measurePlaces(() => ({ cache: ["Cache", "Code Cache"].map((name) => path.join(dataDir, "Partitions", BROWSER_PARTITION_FOLDER, name)) })),
  ...listMeasured({ cache: "ブラウザのキャッシュ" }),
});
