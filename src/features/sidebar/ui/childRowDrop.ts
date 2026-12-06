import type { Chat } from "@shared/chat/types";
import { ancestorsOf, rootChatOf } from "@/features/chat/ui";
import { topmostChats } from "@/features/chatList/ui";

/**
 * 子チャットの行をサイドバーの行に重ねたときの扱い（子チャットを親から外す）:
 * into = 重ねた行（自分の先祖。いまの親は除く）の子に上げる / between = 親のないチャットにして、その行の前後へ置く（まとめないときの一覧の行の間）/
 * block = 落とせない（同じ家系の先祖でない行: いまの親・自分・兄弟・自分の子孫など。外側のグループの落とし先へも渡さない）/
 * null = 行では受けない（子チャットでない・ほかのプロジェクト・ほかのまとまりの行。外側の落とし先に任せる）
 */
export type ChildRowDrop = "into" | "between" | "block";

type DropChat = Pick<Chat, "id" | "parent_chat_id" | "project_id" | "pinned" | "archived_at">;

/** flatList: まとめないときの一覧か（グループ別・作業場所別では、行の間でなくまとまりの見出しへ落とす） */
export function childRowDrop<T extends DropChat>(dragged: T, target: T, lookup: (id: number) => T | undefined, flatList: boolean): ChildRowDrop | null {
  if (dragged.parent_chat_id === null || dragged.project_id !== target.project_id) return null;
  if (rootChatOf(dragged, lookup).id === rootChatOf(target, lookup).id) {
    // 上げられるのは自分の先祖のうち、いまの親より上だけ
    return ancestorsOf(dragged, lookup).slice(0, -1).some((a) => a.id === target.id) ? "into" : "block";
  }
  if (flatList && target.parent_chat_id === null && !target.pinned && target.archived_at === null) return "between";
  return null;
}

/** 選んだ複数に、ほかの家系のチャットが混ざっていて、まとめて重ねた行の子にできないとき */
export const MIXED_FAMILY_REASON = "ほかの家系のチャットが混ざっているので、まとめて子にできません";

/** 運んだもの（選んでいた複数も）を行に重ねたときの扱い。chats は親から外すもの、note は除いたものの知らせ、block の reason は落とせない理由（なければ黙って落とせない） */
export type ChildRowsDrop<T> = { kind: "into" | "between"; chats: T[]; note: string | null } | { kind: "block"; reason: string | null } | null;

/**
 * 運んだもの（1 つか、選んでいた複数）を行に重ねたときの扱い。1 つ（先祖と一緒に選んだ子は先祖についていくので数えない）なら childRowDrop のまま
 * （作業中かは外すときに確かめる）。複数のときは、子チャットが混ざっていて、全部がその行の子孫ならまとめてその行の子に上げる（もう直接の子のものは動かさない・
 * 作業中のものは外せないので除いて知らせる。detachReason は外せない理由）。ほかの家系のものが混ざっていれば落とせない。
 * 子チャットがない・ほかのプロジェクト・その行の家系と関係ないものだけなら null（並べ替え・グループの落とし先に任せる）
 */
export function childRowsDrop<T extends DropChat>(
  dragged: readonly T[],
  target: T,
  lookup: (id: number) => T | undefined,
  flatList: boolean,
  detachReason: (chat: T) => string | null,
): ChildRowsDrop<T> {
  const top = topmostChats(dragged, (id) => lookup(id)?.parent_chat_id ?? null);
  if (top.length === 1) {
    const one = childRowDrop(top[0], target, lookup, flatList);
    return one === null ? null : one === "block" ? { kind: "block", reason: null } : { kind: one, chats: top, note: null };
  }
  if (!top.some((c) => c.parent_chat_id !== null) || top.some((c) => c.project_id !== target.project_id)) return null;
  if (top.every((c) => ancestorsOf(c, lookup).some((a) => a.id === target.id))) {
    const movers = top.filter((c) => c.parent_chat_id !== target.id);
    const chats = movers.filter((c) => detachReason(c) === null);
    const busy = movers.filter((c) => detachReason(c) !== null);
    if (chats.length > 0) return { kind: "into", chats, note: busy.length > 0 ? `作業中の ${busy.length} 件は移しません` : null };
    // 全部がもう直接の子なら黙って落とせない（1 件のときのいまの親と同じ）
    if (busy.length === 0) return { kind: "block", reason: null };
    return { kind: "block", reason: busy.length === 1 ? detachReason(busy[0]) : `作業中の ${busy.length} 件は移せません` };
  }
  const family = rootChatOf(target, lookup).id;
  return top.some((c) => rootChatOf(c, lookup).id === family) ? { kind: "block", reason: MIXED_FAMILY_REASON } : null;
}
