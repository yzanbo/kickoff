// しまう・消す・移す前の確かめに添える、作業場所を移す予約の数（予約はコアの送信待ちにあり、画面は開いたチャットの分しか持たないので、聞く直前にコアから読む）
import type { RefusalReason } from "@shared/chat/reservation";
import type { Chat } from "@shared/chat/types";
import { WORKPLACE_HELD_NOTE } from "@shared/foundation/workplaceHold";
import { chatQueueApi } from "@/features/chat/ui/api/queue";
import { allDescendantsOf } from "@/features/chat/ui/store/chatFamilies";

/** 予約のあるチャットを、いましまえない・消せない・移せない理由の文 */
export const REFUSAL_NOTES: Record<RefusalReason, string> = {
  busy: "作業場所を移す予約があり、チャットか子チャットが作業中です。終わってから（または中断してから）行ってください。",
  preparing: "作業場所を用意しています。用意が済むのを待つか、チャットの［やめる］を押してから行ってください。",
  cancelling: "作業場所を移す予約を取りやめています。片付けが済むのを待ってから行ってください。",
  held: `${WORKPLACE_HELD_NOTE}。`,
};

interface FamilyOptions {
  /** アーカイブ済みの子孫も数える */
  archived?: boolean;
}

/**
 * 取りやめられる予約の数と、いま断られる理由（なければ null。いくつもあれば初めの 1 つ）。targets には、先祖と一緒にその子孫を入れない。
 * 家系のどれかが作業中・用意中なら、コアはその家系の予約をどれもやめずに断るので、家系ごとに見る。読めなければ 0（コアが予約を見つけたら断る）
 */
export async function reservationsIn(targets: readonly Pick<Chat, "id">[], { archived = false }: FamilyOptions = {}): Promise<{ cancellable: number; refused: RefusalReason | null }> {
  const { chat_ids, refusals } = await chatQueueApi("GET /api/reservations").catch(() => ({ chat_ids: [], refusals: [] }));
  if (chat_ids.length === 0) return { cancellable: 0, refused: null };
  const held = new Set(chat_ids);
  const reasons = new Map(refusals.map((r) => [r.chat_id, r.reason]));
  let cancellable = 0;
  let refused: RefusalReason | null = null;
  for (const target of targets) {
    const family = [target.id, ...(await allDescendantsOf([target])).filter((c) => archived || c.archived_at === null).map((c) => c.id)];
    const count = family.filter((id) => held.has(id)).length;
    if (count === 0) continue;
    const reason = family.flatMap((id) => reasons.get(id) ?? [])[0];
    if (reason) refused ??= reason;
    else cancellable += count;
  }
  return { cancellable, refused };
}

/**
 * 取りやめられる予約の数。選んだのが 1 件で、いま断られるなら、聞く前に理由を投げる（取り消すと聞いてから断らないように）。
 * まとめて選んだときは、断られるものだけをコアが残し、あとでまとめて知らせる
 */
export async function cancellableCountOf(targets: readonly Pick<Chat, "id">[], options?: FamilyOptions): Promise<number> {
  const { cancellable, refused } = await reservationsIn(targets, options);
  if (refused && targets.length === 1) throw new Error(REFUSAL_NOTES[refused]);
  return cancellable;
}

/** 予約を取りやめることの文（なければ空） */
export const reservedNote = (count: number): string => (count === 0 ? "" : `作業場所を移す予約${count === 1 ? "" : ` ${count} 件`}は取り消します（タスクを頼んでいたら、頼む前の状態に戻ります）。`);
