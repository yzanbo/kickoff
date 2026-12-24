import type { Chat } from "@shared/chat/types";
import { ancestorsOf, rootChatOf, topmostChats } from "@/features/chat/ui";
import { skipBusy } from "@/features/chatList/ui";
import { byChildRow } from "./childRowsModel";

/**
 * 子チャットの行をサイドバーの行に重ねたときの扱い（子チャットを親から外す）:
 * into = 重ねた行（自分の先祖。いまの親は除く）の子に上げる / between = 親のないチャットにして、その行の前後へ置く（まとめないときの一覧の行の間）/
 * block = 落とせない（同じ家系の先祖でない行: いまの親・自分・兄弟・自分の子孫など。外側のグループの落とし先へも渡さない）/
 * null = 行では受けない（子チャットでない・ほかのプロジェクト・ほかのまとまりの行。外側の落とし先に任せる）
 */
export type ChildRowDrop = "into" | "between" | "block";

type DropChat = Pick<Chat, "id" | "parent_chat_id" | "project_id" | "pinned" | "archived_at">;

/** まとめないときの一覧に並ぶ、親のない行か（flatList: まとめないときの一覧か。グループ別・作業場所別では、行の間でなくまとまりの見出しへ落とす） */
const isListRow = (target: DropChat, flatList: boolean): boolean => flatList && target.parent_chat_id === null && target.archived_at === null;

/**
 * 子チャットを親から外して、その行の前後へ置けるか。ふつうのチャットの並べ替えと同じく、固定が同じどうしの行の間だけ
 * （固定が違うと、落とした所でなく「固定」の中か外へ並ぶ）
 */
const fitsBeside = (chats: readonly DropChat[], target: DropChat, flatList: boolean): boolean => isListRow(target, flatList) && chats.every((c) => c.pinned === target.pinned);

/** 1 件を重ねたときの扱い（作業中で外せないかは childRowsDrop が見る） */
export function childRowDrop<T extends DropChat>(dragged: T, target: T, lookup: (id: number) => T | undefined, flatList: boolean): ChildRowDrop | null {
  if (dragged.parent_chat_id === null || dragged.project_id !== target.project_id) return null;
  if (rootChatOf(dragged, lookup).id === rootChatOf(target, lookup).id) {
    // 上げられるのは自分の先祖のうち、いまの親より上だけ
    return ancestorsOf(dragged, lookup).slice(0, -1).some((a) => a.id === target.id) ? "into" : "block";
  }
  return fitsBeside([dragged], target, flatList) ? "between" : null;
}

/** 選んだ複数に、ほかの家系のチャットが混ざっていて、まとめて重ねた行の子にできないとき */
export const MIXED_FAMILY_REASON = "ほかの家系のチャットが混ざっているので、まとめて子にできません";

/** 親のないチャットと子チャットを一緒に、まとめないときの一覧の行の間へ運んだとき（どちらかだけなら、並べ替える・親から外して置く） */
export const MIXED_CHILD_REASON = "子チャットが混ざっているので、まとめて並べ替えられません";

/**
 * 運んだもの（選んでいた複数も）を行に重ねたときの扱い。into の chats は子に上げるもの、between の chats は親から外すもの（along は一緒に運んだ、
 * その下のアーカイブ済みのもの。外したら一緒に戻す）、note は除いたものの知らせ。block の reason は落とせない理由（なければ黙って落とせない）
 */
export type ChildRowsDrop<T> =
  | { kind: "into"; chats: T[]; note: string | null }
  | { kind: "between"; chats: T[]; along: T[]; note: string | null }
  | { kind: "block"; reason: string | null }
  | null;

/**
 * 運んだもの（1 つか、選んでいた複数）を行に重ねたときの扱い。1 つ（先祖と一緒に選んだ子は先祖についていくので数えない）なら childRowDrop のまま。
 * 複数のときは、全部がその行の子孫ならまとめてその行の子に上げ（もう直接の子のものは動かさない）、どれも子チャットなら、まとめないときの一覧の行の間へ
 * まとめて置く。その行の家系とほかの家系が混ざれば落とせず、一覧の行の間へ親のないチャットと子チャットを一緒には置けない。
 * 作業中のものは外せないので、1 つなら落とせず、複数なら除いて知らせる（detachReason は外せない理由）。
 * 子チャットがない・ほかのプロジェクト・その行の間に置けないものなら null（並べ替え・グループの落とし先に任せる）
 */
export function childRowsDrop<T extends DropChat>(
  dragged: readonly T[],
  target: T,
  lookup: (id: number) => T | undefined,
  flatList: boolean,
  detachReason: (chat: T) => string | null,
): ChildRowsDrop<T> {
  const top = topmostChats(dragged, (id) => lookup(id)?.parent_chat_id ?? null);
  /** いまの親から外す（作業中のものを除く。全部がそうなら落とせない） */
  const detach = (kind: "into" | "between", chats: readonly T[]): ChildRowsDrop<T> => {
    const v = skipBusy(chats, detachReason);
    if (v.kind !== "ok") return { kind: "block", reason: v.kind === "blocked" ? v.reason : null };
    if (kind === "into") return { kind, chats: v.plan, note: v.note };
    const going = new Set(v.plan.map((c) => c.id));
    // 子チャットだけを先にしまっていたら、先祖を戻しても戻らない（グループへ落としたときの planGroupDrop と同じ）
    const along = dragged.filter((c) => c.archived_at !== null && ancestorsOf(c, lookup).some((a) => going.has(a.id)));
    return { kind, chats: v.plan, along, note: v.note };
  };
  if (top.length === 1) {
    const one = childRowDrop(top[0], target, lookup, flatList);
    if (one === "into" || one === "between") return detach(one, top);
    return one && { kind: "block", reason: null };
  }
  if (!top.some((c) => c.parent_chat_id !== null) || top.some((c) => c.project_id !== target.project_id)) return null;
  if (top.every((c) => ancestorsOf(c, lookup).some((a) => a.id === target.id))) {
    const movers = top.filter((c) => c.parent_chat_id !== target.id);
    // 全部がもう直接の子なら黙って落とせない（1 件のときのいまの親と同じ）
    return movers.length === 0 ? { kind: "block", reason: null } : detach("into", movers);
  }
  const family = rootChatOf(target, lookup).id;
  if (top.some((c) => rootChatOf(c, lookup).id === family)) return { kind: "block", reason: MIXED_FAMILY_REASON };
  if (top.every((c) => c.parent_chat_id !== null)) return fitsBeside(top, target, flatList) ? detach("between", top) : null;
  // アーカイブ済みが混ざっていれば、外側のアーカイブから戻す落とし先に任せる
  return isListRow(target, flatList) && dragged.every((c) => c.archived_at === null) ? { kind: "block", reason: MIXED_CHILD_REASON } : null;
}

/**
 * 運んだ子チャットを、サイドバーに並ぶ順（親のないチャットの並び ids → 親の行の下の順）にする。運んだものは、つかんだもの・選んだ順に届くので、
 * まとめて行の間へ置く前にそろえる
 */
export function inRowOrder(chats: readonly Chat[], ids: readonly number[], lookup: (id: number) => Chat | undefined): Chat[] {
  const rank = new Map(ids.map((id, i) => [id, i]));
  const rankOf = (chat: Chat) => rank.get(chat.id) ?? ids.length;
  const paths = new Map(chats.map((c) => [c.id, [...ancestorsOf(c, lookup), c]]));
  // 根からの道筋が分かれた所の、2 つの行の並びで決まる
  return [...chats].sort((a, b) => {
    const [pathA, pathB] = [paths.get(a.id) ?? [a], paths.get(b.id) ?? [b]];
    const at = pathA.findIndex((c, i) => c.id !== pathB[i]?.id);
    const [rowA, rowB] = [pathA[at] ?? a, pathB[at] ?? b];
    return (at === 0 ? rankOf(rowA) - rankOf(rowB) : 0) || byChildRow(rowA, rowB);
  });
}
