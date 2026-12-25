// ノートのチャットが預かっている指示（送信待ち）の件数と、自動で始まるか。チャットの欄を開いていないノートの画面でも出せるよう、
// 記録を持たずに件数だけを読む（開いたチャットの中身を持つ chatStore には入れない。入れると、開いていないチャットの記録まで抱える）
import type { QueueState } from "@shared/chat/chatLive";
import { isQueueAction } from "@shared/chat/queueActions";
import { behindReservation, heldAfter } from "@shared/chat/queueHold";
import { skipsHold } from "@shared/chat/reservation";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { useNoteChatOf } from "./knownChats";

export interface NoteQueue {
  /** 預かっている指示の数（圧縮・消去の行は数えない） */
  count: number;
  /** auto = いまの作業かノートの準備が終われば始まる / stopped = 利用者が送信待ちを止めている / other = ほかの確かめ・待ち（始まるとは言えない） */
  start: "auto" | "stopped" | "other";
  /** これから足す指示が、作業やノートの準備が終わっても自動では送られないか（途中の線・人の答えを待つ予約・ほかの確かめ・待ちの後ろに並ぶ） */
  blocked: boolean;
}

/**
 * 送信待ちの様子から件数と始まり方。通信・使用枠の回復を待つ間は、コアが paused も立てるので先に見分ける（利用者が止めたのではない）。
 * 次に止めているかを見る（作業中は、止めていても待つ理由が busy になる）
 */
export function noteQueueOf(queue: QueueState): NoteQueue {
  const count = queue.messages.filter((m) => !isQueueAction(m)).length;
  const auto = queue.waiting === "note" || queue.waiting === "busy";
  const blocked = heldAfter(queue, queue.messages.length) !== null || behindReservation(queue, queue.messages.length) || (queue.waiting !== null && !auto);
  if (queue.waiting === "recovery") return { count, start: "other", blocked };
  const move = queue.messages[0]?.move;
  const hold = move && skipsHold(move, 0) ? null : heldAfter(queue, 0);
  if (hold === "paused") return { count, start: "stopped", blocked };
  // 頭が人の答えを待つ予約なら、作業が終わっても始まらない
  return { count, start: auto && hold === null && !behindReservation(queue, 1) ? "auto" : "other", blocked };
}

const noteQueues = createKeyedStore<number, NoteQueue>({
  load: (chatId) => chatsApi.chatDetail(chatId, { limit: 1 }).then((d) => noteQueueOf(d.live.queue)),
  reduce: {
    chat_live: (data, e, chatId) => {
      if (e.chat_id !== chatId) return data;
      const next = noteQueueOf(e.live.queue);
      return next.count === data.count && next.start === data.start && next.blocked === data.blocked ? data : next;
    },
  },
  dropOn: { chat_deleted: (e) => e.id },
});

/** そのノートのチャットが預かっている指示（チャットがない・読むまで・読めない・active が false なら undefined） */
export function useNoteQueue(projectId: number, notePath: string, active: boolean): NoteQueue | undefined {
  const chat = useNoteChatOf(projectId, notePath);
  return useKeyedStore(noteQueues, active ? chat?.id : undefined).data;
}
