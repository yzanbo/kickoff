import type { Chat } from "@shared/chat/types";
import { moveInList, type DropSide } from "@/foundation/ui/lib/moveInList";
import { topmostChats } from "@/features/chat/ui";
import { canMoveTogether, mixesPinned, PASS, type ReceiverLookup, type TargetRule, type TargetVerdict } from "@/features/chatList/ui";
import { childRowsDrop, inRowOrder } from "./childRowDrop";

// サイドバーのチャットの行の落とし先の判断（純粋。手動の並べ替えと、子チャットを親から外す・上げる）

/** 行の落とし先の値（order はそのページの保存する並び（絞り込まない・下書きのない useChatOrder の ids）と並べ替えの範囲） */
export interface RowTargetContext {
  chat: Chat;
  order: { ids: readonly number[]; scope: ReadonlyMap<number, string> };
  /** まとめないときの一覧か（子チャットの行を行の間へ落とすと、親のないチャットにしてその位置へ置く） */
  flatList: boolean;
}

/**
 * 行へ落としたときの計画（move = 並べ替え / into = その行の子に上げる / between = 親のないチャットにして、その行の前後へこの並びのまま続けて置く。
 * along は一緒に運んだ、その下のアーカイブ済みのもの）
 */
export type RowDropPlan = { kind: "move"; moved: number[]; side: DropSide } | { kind: "into"; chats: Chat[] } | { kind: "between"; chats: Chat[]; along: Chat[]; side: DropSide };

/**
 * 子チャットを運んで行に重ねたときの判断（childRowsDrop。子チャットのドラッグでなければ null）。落とせない（同じ家系の先祖でない行）ときは、
 * 理由があれば blocked（行に印は出さず、カーソルの横に理由）、なければ ignore（黙って落とせない）。どちらも外側の落とし先へ渡さない
 */
function childVerdict(chats: readonly Chat[], { chat, order, flatList }: RowTargetContext, half: DropSide, lookup: ReceiverLookup): TargetVerdict<RowDropPlan> | null {
  const drop = childRowsDrop(chats, chat, lookup.chatOf, flatList, lookup.detachReason);
  if (drop === null) return null;
  if (drop.kind === "block") return drop.reason === null ? { kind: "ignore" } : { kind: "blocked", reason: drop.reason };
  if (drop.kind === "into") return { kind: "ok", plan: { kind: "into", chats: drop.chats }, note: drop.note, passOn: false, at: "into" };
  return { kind: "ok", plan: { kind: "between", chats: inRowOrder(drop.chats, order.ids, lookup.chatOf), along: drop.along, side: half }, note: drop.note, passOn: false, at: half };
}

/** 固定したものとしていないものを一緒に、同じまとまりの行の間へ運んだとき（どちらかだけなら、固定が同じ行の間で並べ替える） */
export const MIXED_PINNED_REASON = "固定したチャットと固定していないチャットが混ざっているので、まとめて並べ替えられません";

/**
 * 並べ替えと子の行の落とし先（行の表の drop が reorder の行）: 子チャットのドラッグは childVerdict。ほかは同じ範囲のチャットどうしだけ並べ替え
 * （先祖と一緒に選んだ子は先祖についていくので数えない）、カーソルが行の上半分なら前・下半分なら後ろ。落としても保存する並びが変わらない所
 * （動かすもののすぐ前後。間に下書きの行があっても、保存する並びで数える）は unchanged。同じまとまりの中で固定だけが混ざっていれば、理由を出して落とせない。
 * ほかの範囲・ほかのプロジェクト・自分の行は外へ渡す
 */
export const rowRule: TargetRule<RowTargetContext, RowDropPlan> = {
  plan: ({ context, half }, dragged, lookup) => {
    if (dragged.kind !== "chats" || dragged.chats.length === 0) return PASS;
    const child = childVerdict(dragged.chats, context, half, lookup);
    if (child) return child;
    const moved = topmostChats(dragged.chats, lookup.parentOf).map((c) => c.id);
    if (mixesPinned(context.order.scope, moved, context.chat.id)) return { kind: "blocked", reason: MIXED_PINNED_REASON };
    if (!canMoveTogether(context.order.scope, moved, context.chat.id)) return PASS;
    if (moveInList(context.order.ids, moved, context.chat.id, half) === null) return { kind: "unchanged" };
    return { kind: "ok", plan: { kind: "move", moved, side: half }, note: null, passOn: false, at: half };
  },
  otherWindow: false,
};

/** 子の行だけの落とし先（行の表の drop が child の行。並べ替えはせず、子チャットのドラッグだけを受ける） */
export const childRowRule: TargetRule<RowTargetContext, RowDropPlan> = {
  plan: ({ context, half }, dragged, lookup) => (dragged.kind === "chats" && dragged.chats.length > 0 ? (childVerdict(dragged.chats, context, half, lookup) ?? PASS) : PASS),
  otherWindow: false,
};
