// 取ってきた画像の使用容量（設定の「ストレージ」の「キャッシュ」）
import { listMeasured, MEASURE_COST, measurePlaces, type StorageSource } from "@/features/storage/core/index";

export const imageStorageSource = (dir: string): StorageSource => ({
  id: "remoteImages.images",
  kind: "caches",
  cost: MEASURE_COST.data,
  ...measurePlaces(() => ({ images: [dir] })),
  ...listMeasured({ images: "取ってきた画像" }),
});
