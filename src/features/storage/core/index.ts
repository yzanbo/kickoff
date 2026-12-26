// ストレージ（Kickoff 関連の使用容量）の機能のコアの入口
import type { StorageKind } from "@shared/storage/types";
import { createAsideReader } from "@/foundation/core/db/readAside";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { createDiskMeter } from "@/foundation/core/system/diskUsage";
import { StorageMeasurer } from "./measurer";
import { StorageRemover } from "./remover";
import { storageRoutes } from "./routes";
import { MEASURE_COST, measurePlaces, StorageSources, type StorageSource } from "./sources";
import { createStorageStore } from "./store";

export { APP_ONLY, removableRows, type FixedRow } from "./fixedRows";
export { clearStorageJob } from "./store";
export { addPlace, emptyMeasured, listMeasured, MEASURE_COST, measurePlaces, storageRow, TRASH_SOURCE_ID } from "./sources";
export type { Measuring, StorageListing, StorageMeasured, StorageRemoveOutcome, StorageSource } from "./sources";

export interface StorageEnv {
  /** フォルダの使用量を測る補助コマンド（null なら du で測る） */
  diskUsageHelper: string | null;
  /** DB を読む別スレッドのファイル（@/foundation/core/db/readWorker。null なら同じ接続で読む） */
  readWorker: string | null;
  /** アプリ本体のフォルダ（配ったアプリでなければ null で、種類に出さない） */
  appBundle: string | null;
}

export interface StorageApi {
  /** 測る・一覧・消すを登録する（データを持つ機能が、作るときに 1 度だけ呼ぶ） */
  register(source: StorageSource): void;
}

/** 使用容量を種類ごとに測り、選んだものをまとめて消す。種類の中身は、データを持つ機能が api.register で登録する */
export function createStorage(k: Kernel, env: StorageEnv): CoreFeature<StorageApi> {
  const sources = new StorageSources();
  const store = createStorageStore(k.db, k.log);
  const measurer = new StorageMeasurer(k, { sources, results: store.results, meter: createDiskMeter({ helper: env.diskUsageHelper }), read: createAsideReader(k.db, env.readWorker) });
  // 空きを Mac に返すのは消したあとに少しずつ進むので、返し終えたらデータベースの分をもう一度測る
  let returning = false;
  const ofKinds = (kinds: ReadonlySet<StorageKind>) => sources.all().filter((s) => kinds.has(s.kind));
  const remover = new StorageRemover(k, {
    sources,
    store,
    remeasure: (kinds) => {
      // 空きを返し終えるのを待っている間に、ほかの種類を消しても、待つのをやめない
      returning ||= kinds.has("database");
      measurer.request(ofKinds(kinds));
    },
  });
  k.reclaim.onChange(() => {
    if (!returning || k.reclaim.status().state !== "idle") return;
    returning = false;
    measurer.request(ofKinds(new Set(["chats", "database"])));
  });

  if (env.appBundle !== null) sources.register({ id: "storage.app", kind: "app", cost: MEASURE_COST.data, ...measurePlaces(() => ({ app: [env.appBundle!] })) });
  // 保存先のうち、だれも登録していない残り（roots には入れない。入れると、ほかの登録から見て「外側」でなくなる）
  sources.register({ id: "storage.other", kind: "other", cost: MEASURE_COST.data, measure: measurePlaces(() => ({ rest: [k.paths.dataDir] })).measure });

  return {
    name: "storage",
    api: { register: sources.register },
    routes: [storageRoutes(k, { sources, store, measurer, remover })],
    start: () => {
      store.results.keepOnly(sources.all().map((s) => s.id));
      remover.recover();
    },
    stop: async () => {
      remover.stop();
      await measurer.stop();
    },
    lingering: remover.lingering,
    finishBeforeQuit: remover.unfinished,
  };
}
