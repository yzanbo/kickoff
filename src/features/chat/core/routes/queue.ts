// 送信待ちのルート（取り決めは @shared/chat/contract.ts の chatQueueContract）
import { chatQueueContract } from "@shared/chat/contract";
import { isMakingMove } from "@shared/chat/reservation";
import type { ChatRouteDeps } from "./deps";
import { implement } from "@/foundation/core/http/implement";
import { parseId } from "@/foundation/core/http/input";
import { queueCommandsSchema, queueEditingSchema, queueSendSchema, reservationCancelSchema, reservationStartSchema } from "./sendSchemas";

/**
 * 送信待ち（作業中のチャットに送った次の指示の列）と預かり: 命令の列で変える・すぐ送る・書き直している行を知らせる。
 * 応答はどれも、変えたあとの送信待ち（QueueState。SSE の chat_live の queue と同じ形）。列にない指示は 404、送るものがないなどの状態は 409（step が断る）
 */
export function queueRoutes({ store, runner, chatParam }: Pick<ChatRouteDeps, "store" | "runner" | "chatParam">) {
  return implement(chatQueueContract, {
    context: { chatId: chatParam, draftId: { parse: parseId } },
    "POST /api/chats/:chatId/queue": { body: queueCommandsSchema, run: ({ chatId: chat, body }) => runner.queue(chat.id, body.commands) },
    // 自動で送る次の指示なら、書き直しが終わるまで送らない（途絶えたら外れて送る。列にない指示は数えない）
    "PUT /api/chats/:chatId/queue/editing": { body: queueEditingSchema, run: ({ chatId: chat, body }) => runner.editing(chat.id, body.lane, body.ids) },
    "POST /api/chats/:chatId/queue/send": { body: queueSendSchema, run: ({ chatId: chat, body }) => runner.queueSend(chat.id, body) },
    "POST /api/chats/:chatId/reservation/start": {
      body: reservationStartSchema,
      run: async ({ chatId: chat, body: { id, fix, confirmed } }) => {
        await runner.startReservation(chat.id, id, { fix, confirmed });
        return runner.publicQueue(chat.id);
      },
    },
    "POST /api/chats/:chatId/reservation/cancel": {
      body: reservationCancelSchema,
      run: async ({ chatId: chat, body }) => {
        if (body.leave) await runner.leaveReservation(chat.id, body.id);
        else runner.cancelReservation(chat.id, body.id);
        return runner.publicQueue(chat.id);
      },
    },
    "GET /api/reservations": {
      run: () => {
        const held = runner.allReservations();
        const preparing = held.filter(({ chatId, row: { move } }) => isMakingMove(move) && runner.isBusy(chatId));
        return { chat_ids: held.map(({ chatId }) => chatId), preparing_ids: preparing.map(({ chatId }) => chatId) };
      },
    },
    "GET /api/returned-drafts": { run: () => store.returnedDrafts.list() },
    "POST /api/returned-drafts/:draftId/take": { run: ({ draftId }) => ({ draft: store.returnedDrafts.take(draftId) }) },
  });
}
