// もうすぐ消えるチャットの取り決め（ルートは src/features/chatExpiry/core/routes.ts）。この Mac の画面だけ（端末には開かない）
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { ChatExpiryBody, ChatExpiryItem, ChatExpiryTrashResult } from "./types";

export const chatExpiryContract = {
  /** もうすぐ消えるチャット（残りの日数の少ない順） */
  "GET /api/chat-expiry": route<never, ChatExpiryItem[]>(),
  /** あと 30 日残す（きょうから数え直し、一覧から外す。もう一覧にない組は飛ばす） */
  "POST /api/chat-expiry/keep": empty<ChatExpiryBody>(),
  /** 30 日たって確認を待っている組をゴミ箱に入れる（押したあとで判定し直し、対象でなくなった組は入れずに返す） */
  "POST /api/chat-expiry/trash": route<ChatExpiryBody, ChatExpiryTrashResult>(),
  /** 左上の行が見えていた（出ていた組の、確認なしで消えるまでの日を 1 日進める。同じ日に何度来ても 1 日） */
  "POST /api/chat-expiry/seen": empty<ChatExpiryBody>(),
} as const satisfies Contract;
