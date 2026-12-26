// 埋め込みブラウザの使用容量（設定の「ストレージ」の「キャッシュ」）。ログイン（Cookie など）は同じフォルダのほかの所にあり、キャッシュに数えず、消しもしない
import path from "node:path";
import { BROWSER_PARTITION_FOLDER } from "@shared/browser/partition";
import { APP_ONLY, MEASURE_COST, measurePlaces, removableRows, type StorageSource } from "@/features/storage/core/index";

/** clearCache = メインに頼んで消す（使っている最中のファイルなので、フォルダごとは消さない。Electron のない起動では null） */
export const browserStorageSource = (dataDir: string, clearCache: (() => Promise<void>) | null): StorageSource => ({
  id: "browser.cache",
  kind: "caches",
  cost: MEASURE_COST.data,
  ...measurePlaces(() => ({ cache: ["Cache", "Code Cache"].map((name) => path.join(dataDir, "Partitions", BROWSER_PARTITION_FOLDER, name)) })),
  ...removableRows({
    cache: {
      label: "ブラウザのキャッシュ",
      note: "ブラウザのログインは残ります。前に開いたページは、次に開くときに読み直します。",
      blocked: () => (clearCache ? null : APP_ONLY),
      purge: async () => clearCache?.(),
    },
  }),
});
