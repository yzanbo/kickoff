// 音声入力のモデルの使用容量（設定の「ストレージ」の「音声モデル」）
import { WHISPER_MODELS } from "@shared/voice/models";
import { listMeasured, MEASURE_COST, measurePlaces, type StorageSource } from "@/features/storage/core/index";
import { modelFile } from "./models";

export const voiceStorageSource = (modelsDir: string): StorageSource => ({
  id: "voice.models",
  kind: "voiceModels",
  cost: MEASURE_COST.quick,
  // 落としている途中のもの（.part）も、そのモデルに数える
  ...measurePlaces(() => Object.fromEntries(WHISPER_MODELS.map(({ id }) => [id, ["", ".part"].map((part) => `${modelFile(modelsDir, id)}${part}`)]))),
  ...listMeasured(Object.fromEntries(WHISPER_MODELS.map(({ id, label }) => [id, `音声入力: ${label}`]))),
});
