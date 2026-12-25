// サイドバーの親の行の下の子の行（純粋）: 開閉の決まりと、アーカイブ済みの子の分かれ方（描く ChildChatRows はこの結果を描くだけ）
import { progressOf, type ChatTaskProgress } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import { foldRule, type RememberedFold } from "@/foundation/ui/hooks/foldRule";
import { splitArchived } from "@/foundation/ui/lib/splitArchived";
import { byActive } from "@/features/chat/ui";

export interface ChildRows<R> {
  /** 子の行の開閉（children:<親の ID>。初めは閉じる） */
  open: RememberedFold;
  /** 閉じているときに開閉の行へ塗る、親の行から受けた進み（作業を頼まれたチャットが、子の行のどれかか、その下にあるとき。null = 塗らない） */
  progress: ChatTaskProgress | null;
  /** 子の行（アーカイブ済みに分けたものを除く） */
  rows: readonly R[];
  /**
   * いちばん下の閉じたまとまり「アーカイブ済み」に分けた子（children:<親の ID>/archived。分けないときは rows が空で、まとまりを出さない。
   * 空でも開閉は読む: 「すべて閉じる・開く」は空のまとまりの開閉もそろえる）
   */
  archived: { open: RememberedFold; progress: ChatTaskProgress | null; rows: readonly R[] };
  /** 子がすべてアーカイブ済み（開閉の行を薄くし「アーカイブ済みの子チャット」とする。中は分けずにそのまま並べる） */
  onlyArchived: boolean;
  /** 開閉の行の子孫の数に、アーカイブ済みも数えるか（親ごとアーカイブした・すべてアーカイブ済み） */
  countArchived: boolean;
}

/** 親の行の下の子の行の開閉（children:<親の ID>。初めは閉じる） */
export const childFold = (parentId: number): RememberedFold => foldRule(`children:${parentId}`, false);

/** 同じ親の下の 2 つの子の行の、並ぶ順（childRowsOf と同じ。店から最後に動いた順で届き、アーカイブ済みは下のまとまりに分かれる） */
export const byChildRow = (a: Chat, b: Chat): number => Number(a.archived_at !== null) - Number(b.archived_at !== null) || byActive(a, b);

/**
 * 親の行の下の子の行（子がなければ null）。アーカイブ済みの子（アーカイブ済みを出しているときだけ届く）は、プロジェクトのアーカイブ済みと同じく
 * いちばん下の閉じたまとまりに分ける。親がアーカイブ済み（親ごとアーカイブした子はすべてアーカイブ済み）か、子がすべてアーカイブ済みなら分けない
 * （同じ見出しを二重にしない）。rowOf は子 1 つの行（子の子も同じ形でたどる）。carried は、作業を頼まれたチャットの代わりに親の側へ出す進み（rowTableModel が決める）
 */
export function childRowsOf<R>(parent: Chat, childrenOf: ReadonlyMap<number, readonly Chat[]>, rowOf: (child: Chat) => R, carried: ChatTaskProgress | null): ChildRows<R> | null {
  const kids = childrenOf.get(parent.id);
  if (!kids?.length) return null;
  const parentArchived = parent.archived_at !== null;
  const [active, archived] = parentArchived ? [kids, []] : splitArchived(kids);
  const onlyArchived = active.length === 0;
  const below = (chats: readonly Chat[]) => (carried && chats.some((c) => progressOf(c)?.worker_chat_id === carried.worker_chat_id) ? carried : null);
  return {
    open: childFold(parent.id),
    progress: below(kids),
    rows: (onlyArchived ? kids : active).map(rowOf),
    archived: { open: foldRule(`children:${parent.id}/archived`, false), progress: onlyArchived ? null : below(archived), rows: (onlyArchived ? [] : archived).map(rowOf) },
    onlyArchived,
    countArchived: parentArchived || onlyArchived,
  };
}
