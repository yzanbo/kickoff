// 音声入力の機能のコアの入口（ほかの機能はここだけを読む）
import path from "node:path";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { StorageApi } from "@/features/storage/core/index";
import { voiceRoutes } from "./routes/voice";
import { VoiceService } from "./service";
import { voiceStorageSource } from "./storageSource";
import type { TimedSegment } from "./timed";
import type { TimedOptions } from "./types";

export type { TimedSegment } from "./timed";
export type { TimedOptions } from "./types";

/** OS の音声認識と、テストで差し替える文字起こしの処理・コマンドの探し方・ダウンロード */
export type VoiceEnv = Pick<ConstructorParameters<typeof VoiceService>[0], "speech" | "engines" | "findTools" | "fetch">;

/** ほかの機能（会議の録音）に出す、時刻付きの文字起こしと、その準備の確かめ */
export interface VoiceApi {
  /** 方法・言語・モデルで起こせないときの理由（起こせるなら null。音声入力のオン・オフは見ない） */
  timedUnreadyReason(opts: TimedOptions): Promise<string | null>;
  /** 音声のファイルを時刻付きで起こす（準備ができていない・起こせなかったら理由で 400） */
  transcribeTimed(file: string, opts: TimedOptions): Promise<TimedSegment[]>;
  /** モデルを使っている間は消させない理由（消せないなら文、使っていなければ null）を足す */
  addModelHold(hold: () => string | null): void;
  /** 文字起こし・足した理由で、いまモデルを消せない理由（なければ null） */
  modelsBusy(): string | null;
}

/** 音声入力の文字起こし（モデルは保存先の models/ に置く。開発版と製品版で別） */
export function createVoice(k: Kernel, deps: { storage: StorageApi }, env: VoiceEnv): CoreFeature<VoiceApi> {
  const modelsDir = path.join(k.paths.dataDir, "models");
  const voice = new VoiceService({ store: k, modelsDir, publish: (e) => k.bus.publish(e), ...env });
  deps.storage.register(voiceStorageSource(modelsDir, voice));
  return {
    name: "voice",
    api: {
      timedUnreadyReason: (opts) => voice.timedUnreadyReason(opts),
      transcribeTimed: (file, opts) => voice.transcribeTimed(file, opts),
      addModelHold: (hold) => voice.addModelHold(hold),
      modelsBusy: () => voice.modelsBusy(),
    },
    routes: [voiceRoutes({ voice })],
    stop: () => voice.downloads.stopAll(),
  };
}
