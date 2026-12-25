// しまう・消す・移す前の確かめに添える、作業場所を移す予約の数（予約はコアの送信待ちにあり、画面は開いたチャットの分しか持たないので、聞く直前にコアから読む）
import type { Chat } from "@shared/chat/types";
import { chatQueueApi } from "@/features/chat/ui/api/queue";
import { allDescendantsOf } from "@/features/chat/ui/store/chatFamilies";

/** チャットとその子孫のうち、作業場所を移す予約があるものの数（archived: アーカイブ済みの子孫も数える）。読めなければ 0（コアが予約を見つけたら断る） */
export async function reservedCountOf(targets: readonly Pick<Chat, "id">[], { archived = false }: { archived?: boolean } = {}): Promise<number> {
  const reserved = await chatQueueApi("GET /api/reservations").then(
    (r) => new Set(r.chat_ids),
    () => new Set<number>(),
  );
  if (reserved.size === 0) return 0;
  const family = [...targets.map((t) => t.id), ...(await allDescendantsOf(targets)).filter((c) => archived || c.archived_at === null).map((c) => c.id)];
  return new Set(family.filter((id) => reserved.has(id))).size;
}

/** 予約を取りやめることの文（なければ空） */
export const reservedNote = (count: number): string => (count === 0 ? "" : `作業場所を移す予約${count === 1 ? "" : ` ${count} 件`}は取り消します（タスクを頼んでいたら、頼む前の状態に戻ります）。`);
