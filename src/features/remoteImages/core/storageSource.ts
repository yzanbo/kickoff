// 取ってきた画像の使用容量（設定の「ストレージ」の「キャッシュ」）
import { MEASURE_COST, measurePlaces, removableRows, type StorageSource } from "@/features/storage/core/index";

export const imageStorageSource = (dir: string, clear: () => Promise<void>): StorageSource => ({
  id: "remoteImages.images",
  kind: "caches",
  cost: MEASURE_COST.data,
  ...measurePlaces(() => ({ images: [dir] })),
  ...removableRows({ images: { label: "取ってきた画像", note: "チャットとノートの外の画像は、次に表示するときに取り直します。元のページから消えた画像は、見られなくなります。", purge: clear } }),
});
