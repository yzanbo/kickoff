import { useCallback, useMemo } from "react";
import { chatSearchText } from "@shared/chat/chatLabel";
import type { Chat } from "@shared/chat/types";

/**
 * チャットを名前で絞り込む（ボード・サイドバーの検索欄。⌘F）。タスクのチャットは番号でも当たる（「0063」「63」。chatSearchText）。
 * チャットの中のやり取りの全文検索は、別のパネル（ボードの検索欄の横のボタン・⌘K の「チャット内の文言」）で行う。
 * projectName を渡すと、番号の前にプロジェクトの名前を付けた形（「kickoff 0063」）でも当たる（番号にプロジェクトの名前を付けて出す全プロジェクトのボード）。
 * matches は検索語（と projectName）が変わるまで同じ関数なので、絞り込みの useMemo の依存に使える
 */
export function useChatSearch(query: string, projectName?: (projectId: number) => string) {
  const keyword = query.trim();
  const lower = keyword.toLowerCase();
  /** 検索語がなければすべて一致 */
  const matches = useCallback(
    (chat: Chat) => !lower || chatSearchText(chat, { project: projectName?.(chat.project_id) ?? null }).toLowerCase().includes(lower),
    [lower, projectName],
  );
  return useMemo(() => ({ keyword, matches }), [keyword, matches]);
}
