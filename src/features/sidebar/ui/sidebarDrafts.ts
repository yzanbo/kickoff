import type { Chat } from "@shared/chat/types";
import type { PlacedDraft } from "@/features/chatPanel/ui";

const EMPTY: never[] = [];

/** まとめるときはピン留めした下書きも所属先へ。まとめないときだけ「固定」に抜き出す */
export function splitPinnedDrafts<D extends { pinned: boolean }>(all: D[], extract: boolean): { drafts: D[]; pinnedDrafts: D[] } {
  if (!all.some((d) => d.pinned)) return { drafts: all, pinnedDrafts: EMPTY };
  if (!extract) return { drafts: [...all].sort((a, b) => Number(b.pinned) - Number(a.pinned)), pinnedDrafts: EMPTY };
  const drafts = all.filter((d) => !d.pinned);
  return { drafts: drafts.length === 0 ? EMPTY : drafts, pinnedDrafts: all.filter((d) => d.pinned) };
}

/** 下書きと、その下書きを並べるまとまりのチャット（match があれば、そのうち下書きと同じまとまりに出すものだけ） */
export interface DraftSlot {
  drafts: readonly PlacedDraft[];
  chats: readonly Chat[];
  match?: (chat: Chat, draft: PlacedDraft) => boolean;
}

/** 下書きの行の置き場所（useDraftPlacement）: チャットの ID → その行のすぐ後ろに置く下書き。ここに入らない下書きは、まとまりのいちばん上に置く */
export type DraftsAfter = ReadonlyMap<number, readonly PlacedDraft[]>;

/** 下書きのうち、チャットの行の後ろに置かないもの（まとまりのいちばん上に置く）。どれも置くなら同じ配列 */
export function unplacedDrafts<D extends PlacedDraft>(drafts: D[], after: DraftsAfter): D[] {
  if (after.size === 0 || drafts.length === 0) return drafts;
  const placed = new Set([...after.values()].flat());
  return drafts.some((d) => placed.has(d)) ? drafts.filter((d) => !placed.has(d)) : drafts;
}
