// 通知の取り決め（ルートは src/features/notifications/core/routes/viewing.ts）。見ているものの知らせは、この Mac の画面も端末も使う
import { empty, type Contract } from "@shared/foundation/contract";
import type { ViewingBody } from "./types";

export const notificationsContract = {
  /** いま見ているもの（だれかが見ているチャット・CI の画面の知らせは通知しない） */
  "PUT /api/viewing": empty<ViewingBody>({ access: "device" }),
} as const satisfies Contract;
