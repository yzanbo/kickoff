// 音声入力のモデルの使用容量（設定の「ストレージ」の「音声モデル」）
import { WHISPER_MODELS } from "@shared/voice/models";
import { MEASURE_COST, measurePlaces, removableRows, type FixedRow, type StorageSource } from "@/features/storage/core/index";
import { modelFile } from "./models";
import type { VoiceService } from "./service";

type Models = Pick<VoiceService, "modelsBusy" | "removeModel" | "downloads">;

export const voiceStorageSource = (modelsDir: string, voice: Models): StorageSource => ({
  id: "voice.models",
  kind: "voiceModels",
  cost: MEASURE_COST.quick,
  // 落としている途中のもの（.part）も、そのモデルに数える
  ...measurePlaces(() => Object.fromEntries(WHISPER_MODELS.map(({ id }) => [id, ["", ".part"].map((part) => `${modelFile(modelsDir, id)}${part}`)]))),
  ...removableRows(Object.fromEntries(WHISPER_MODELS.map(({ id, label }) => [id, modelRow(voice, id, `音声入力: ${label}`)]))),
});

const modelRow = (voice: Models, id: string, label: string): FixedRow => ({
  label,
  note: "消したモデルを使う文字起こしは、もう一度ダウンロードするまで動きません。",
  blocked() {
    const download = voice.downloads.state(id);
    // 設定の「音声入力」の削除はダウンロードをやめるが、ここでは進み具合が見えないので、気づかずにやめさせない
    return download && !download.error ? "ダウンロードの途中なので消せません" : voice.modelsBusy();
  },
  purge: () => voice.removeModel(id),
});
