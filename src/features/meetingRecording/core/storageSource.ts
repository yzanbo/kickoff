// 話者分離の使用容量（設定の「ストレージ」）: 落としたモデル（保存先の中）と、Mac が作るモデルの覚え（製品版と開発版で共通）
import fs from "node:fs/promises";
import { MEASURE_COST, measurePlaces, removableRows, type FixedRow, type StorageApi } from "@/features/storage/core/index";

export interface DiarizerStorage {
  modelsDir: string;
  cacheDir: string;
  /** 録音・文字起こし・話者の分析の途中で消せない理由（なければ null） */
  busy(): string | null;
}

export function registerDiarizerStorage(storage: StorageApi, { modelsDir, cacheDir, busy }: DiarizerStorage): void {
  const rowOf = (dir: string, label: string, note: string): FixedRow => ({ label, note, blocked: busy, purge: () => fs.rm(dir, { recursive: true, force: true }) });
  storage.register({
    id: "meetingRecording.models",
    kind: "voiceModels",
    cost: MEASURE_COST.quick,
    ...measurePlaces(() => ({ models: [modelsDir] })),
    ...removableRows({ models: rowOf(modelsDir, "会議の録音: 話者の分析", "話者の分析のモデルは、次に分析するときに、もう一度ダウンロードします。") }),
  });
  storage.register({
    id: "meetingRecording.cache",
    kind: "caches",
    cost: MEASURE_COST.data,
    ...measurePlaces(() => ({ cache: [cacheDir] })),
    ...removableRows({ cache: rowOf(cacheDir, "話者の分析のキャッシュ", "話者の分析のキャッシュは、次に分析するときに作り直します（初めの 1 回は時間がかかります）。") }),
  });
}
