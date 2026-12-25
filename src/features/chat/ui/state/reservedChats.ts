// しまう・消す・移す前の確かめに添える、作業場所を移す予約の数（予約はコアの送信待ちにあり、画面は開いたチャットの分しか持たないので、聞く直前にコアから読む）
import type { Chat } from "@shared/chat/types";
import { chatQueueApi } from "@/features/chat/ui/api/queue";
import { allDescendantsOf } from "@/features/chat/ui/store/chatFamilies";

/** 用意の途中の予約があるチャットを、しまえない・消せない・移せない理由 */
export const PREPARING_NOTE = "作業場所を用意しています。用意が済むのを待つか、チャットの［やめる］を押してから行ってください。";

interface FamilyOptions {
  /** アーカイブ済みの子孫も数える */
  archived?: boolean;
}

/** チャットとその子孫の予約のうち、取り消せるものと、用意の途中でコアが断るものの数。読めなければ 0（コアが予約を見つけたら断る） */
export async function reservationsIn(targets: readonly Pick<Chat, "id">[], { archived = false }: FamilyOptions = {}): Promise<{ cancellable: number; preparing: number }> {
  const { held, making } = await chatQueueApi("GET /api/reservations").then(
    (r) => ({ held: new Set(r.chat_ids), making: new Set(r.preparing_ids) }),
    () => ({ held: new Set<number>(), making: new Set<number>() }),
  );
  if (held.size === 0) return { cancellable: 0, preparing: 0 };
  const family = [...new Set([...targets.map((t) => t.id), ...(await allDescendantsOf(targets)).filter((c) => archived || c.archived_at === null).map((c) => c.id)])];
  const preparing = family.filter((id) => making.has(id)).length;
  return { cancellable: family.filter((id) => held.has(id)).length - preparing, preparing };
}

/**
 * 取り消せる予約の数。選んだのが 1 件で、用意の途中なら、聞く前に理由を投げる（取り消すと聞いてから断らないように）。
 * まとめて選んだときは、用意の途中のものだけをコアが断り、あとでまとめて知らせる
 */
export async function cancellableCountOf(targets: readonly Pick<Chat, "id">[], options?: FamilyOptions): Promise<number> {
  const { cancellable, preparing } = await reservationsIn(targets, options);
  if (preparing > 0 && targets.length === 1) throw new Error(PREPARING_NOTE);
  return cancellable;
}

/** 予約を取りやめることの文（なければ空） */
export const reservedNote = (count: number): string => (count === 0 ? "" : `作業場所を移す予約${count === 1 ? "" : ` ${count} 件`}は取り消します（タスクを頼んでいたら、頼む前の状態に戻ります）。`);
