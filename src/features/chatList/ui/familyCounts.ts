// 子チャット（孫・ひ孫も）まで入れた状態ごとの数（サイドバーの閉じた見出し・タブの列のまとまりのチップ）
import type { Chat } from "@shared/chat/types";
import { countedColumnOf, stateCounts, type ApprovalIndex, type StateCounts } from "@shared/chat/stateCounts";

/** チャットの ID → そのチャットと子孫（数える一覧にあるものだけ） */
export type FamilyIndex = ReadonlyMap<number, readonly Chat[]>;

/**
 * 数える一覧（アーカイブしていないチャット。子チャットも入れたもの）から、チャットごとに自分と子孫を引ける表を作る。
 * 祖先をたどるのは一覧にあるものだけ（アーカイブした親の先へは行かない）。親を巡る壊れたデータでも止まるよう、たどった ID を覚える
 */
export function familyIndex(chats: readonly Chat[]): FamilyIndex {
  const byId = new Map(chats.map((c) => [c.id, c]));
  const index = new Map<number, Chat[]>();
  for (const chat of chats) {
    const seen = new Set<number>();
    for (let at: Chat | undefined = chat; at && !seen.has(at.id); at = at.parent_chat_id === null ? undefined : byId.get(at.parent_chat_id)) {
      seen.add(at.id);
      const members = index.get(at.id);
      if (members) members.push(chat);
      else index.set(at.id, [chat]);
    }
  }
  return index;
}

/**
 * まとまりのチャットに、その子孫のうち数える状態（countedColumnOf）のものを足す。タブの列のまとまりのチップの角の数と、押すと出る一覧を同じチャットから作るため、
 * 数ではなくチャットで返す。既読の子孫は足さない（サイドバーでも親の行の下に畳んであり、一覧に並べると親のチャットが埋もれる）。
 * 要対応のように子チャットが親と同じまとまりに並ぶこともあるので、同じチャットは 1 回だけ入れる
 */
export function withCountedDescendants(chats: readonly Chat[], index: FamilyIndex, pending: ApprovalIndex): Chat[] {
  const members = new Map(chats.map((c) => [c.id, c]));
  for (const chat of chats) {
    for (const member of index.get(chat.id) ?? []) if (!members.has(member.id) && countedColumnOf(member, pending) !== null) members.set(member.id, member);
  }
  return [...members.values()];
}

/** まとまりのチャットと、その子孫の状態ごとの数（stateCounts で数える。アーカイブ済みは数えない） */
export const familyCounts = (chats: readonly Chat[], index: FamilyIndex, pending: ApprovalIndex): StateCounts =>
  stateCounts(withCountedDescendants(chats, index, pending), pending);
