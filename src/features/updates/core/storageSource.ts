// 画面と更新のキャッシュの使用容量（設定の「ストレージ」の「キャッシュ」）
import fs from "node:fs/promises";
import path from "node:path";
import type { UpdatesHost } from "@shared/updates/types";
import { APP_ONLY, MEASURE_COST, measurePlaces, removableRows, type StorageSource } from "@/features/storage/core/index";

export const updatesStorageSource = (dataDir: string, updaterCache: string | null, host: UpdatesHost | null): StorageSource => ({
  id: "updates.cache",
  kind: "caches",
  cost: MEASURE_COST.data,
  ...measurePlaces(() => ({ page: ["Cache", "Code Cache"].map((name) => path.join(dataDir, name)), updater: updaterCache === null ? [] : [updaterCache] })),
  ...removableRows({
    page: { label: "画面のキャッシュ", note: "画面のキャッシュは、使ううちにまた作ります。", blocked: () => (host ? null : APP_ONLY), purge: async () => host?.clearPageCache() },
    updater: {
      label: "更新のファイル",
      note: "次の更新では、変わった分だけでなく全部をダウンロードします。",
      // 更新の様子はメインだけが知っている。答えがなければ、入れるのを待っているファイルかもしれないので断る
      blocked: async () => (host ? host.filesHeld().catch(() => "更新の様子を確かめられないので消せません") : APP_ONLY),
      purge: async () => {
        if (updaterCache !== null) await fs.rm(updaterCache, { recursive: true, force: true });
      },
    },
  }),
});
