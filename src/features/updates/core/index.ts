// 版と更新の機能のコアの入口（確かめて入れるのはメイン = desktop/。コアは、残るファイルの大きさだけを答える）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { UpdatesHost } from "@shared/updates/types";
import type { StorageApi } from "@/features/storage/core/index";
import { updatesStorageSource } from "./storageSource";

export interface UpdatesEnv {
  /** 自動更新が取ったファイルを残すフォルダ（配ったアプリでなければ null） */
  updaterCache: string | null;
  /** メインに頼むこと（Electron のない起動では null） */
  host: UpdatesHost | null;
}

export function createUpdates(k: Kernel, deps: { storage: StorageApi }, env: UpdatesEnv): CoreFeature<null> {
  deps.storage.register(updatesStorageSource(k.paths.dataDir, env.updaterCache, env.host));
  return { name: "updates", api: null };
}
