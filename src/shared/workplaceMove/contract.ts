// 作業場所の移動の取り決め。ルートは src/features/workplaceMove/core/routes.ts
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { ProjectMoveBody, WorkplaceMoveBody, WorkplaceMoveCheck, WorkplaceMoved } from "@shared/workplaceMove/types";
import type { Chat } from "@shared/chat/types";

export const workplaceMoveContract = {
  /**
   * 別のプロジェクトへ移す（子チャットも一緒に。移す先がアーカイブしたプロジェクト・作業中があれば 409）。グループ・作業場所は外し、移った先の本体に。
   * group_id があれば、移すのと一緒にそのグループへ入れる（ないグループは 404・移す先のプロジェクトのものでなければ 400。どちらも移す前に）。移したあとのチャット
   */
  "POST /api/chats/:chatId/move": route<ProjectMoveBody, Chat>(),
  /** 移す前の確かめ（元の場所に残る変更・そこで動いているターミナル・移す先にできないワークツリー） */
  "GET /api/chats/:chatId/workplace": route<never, WorkplaceMoveCheck>(),
  /** 作業場所を移す（子チャットは移さない。作業中は 409） */
  "POST /api/chats/:chatId/workplace": route<WorkplaceMoveBody, WorkplaceMoved>(),
  /** AI が予約した作業場所の移動を取り消す（予約がなければ 409） */
  "DELETE /api/chats/:chatId/workplace-move": empty({ access: "device" }),
} as const satisfies Contract;
