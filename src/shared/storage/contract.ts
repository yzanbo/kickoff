// ストレージの取り決め（ルートは src/features/storage/core/routes.ts）。この Mac の画面だけ（容量を読む API も消す API も、端末には開かない）
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { StorageCheck, StorageCheckBody, StorageKindDetail, StorageMeasureBody, StorageOverview, StorageRemoveBody } from "./types";

export const storageContract = {
  /** 画面を開いた: 前の結果を返し、裏で測り直しを始める（測っていれば相乗り） */
  "POST /api/storage/open": route<never, StorageOverview>(),
  "GET /api/storage": route<never, StorageOverview>(),
  "POST /api/storage/measure": empty<StorageMeasureBody>(),
  "GET /api/storage/kinds/:kind": route<never, StorageKindDetail>(),
  /** 選んだものを消すと失うもの */
  "POST /api/storage/check": route<StorageCheckBody, StorageCheck>(),
  /** 消し始める（待たずに返す。進みは GET /api/storage、終わりは SSE の storage_removed。消している間の 2 つ目は 409） */
  "POST /api/storage/remove": route<StorageRemoveBody, StorageOverview>({ status: 202 }),
  "POST /api/storage/notice/dismiss": empty<never>(),
  /** 残ったものがあることを、画面の隅で 1 回だけ知らせる文（なければ null。前の起動の分は、残りを調べ終えてから答える）。見えているウィンドウだけが頼む */
  "POST /api/storage/notice/announce": route<never, { text: string | null }>(),
} as const satisfies Contract;
