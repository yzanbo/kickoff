// 話者分離の使用容量（設定の「ストレージ」）: 落としたモデル（保存先の中）と、Mac が作るモデルの覚え（製品版と開発版で共通）
import { listMeasured, MEASURE_COST, measurePlaces, type StorageApi } from "@/features/storage/core/index";

export function registerDiarizerStorage(storage: StorageApi, { modelsDir, cacheDir }: { modelsDir: string; cacheDir: string }): void {
  storage.register({ id: "meetingRecording.models", kind: "voiceModels", cost: MEASURE_COST.quick, ...measurePlaces(() => ({ models: [modelsDir] })), ...listMeasured({ models: "会議の録音: 話者の分析" }) });
  storage.register({ id: "meetingRecording.cache", kind: "caches", cost: MEASURE_COST.data, ...measurePlaces(() => ({ cache: [cacheDir] })), ...listMeasured({ cache: "話者の分析のキャッシュ" }) });
}
