// ToDo のピル・一覧・操作ボタンの計算（React に依らない純粋関数）
import type { TodoResolution } from "@shared/chat/chatEvent";
import type { TodoResolutionInput } from "@shared/chat/contract";
import { todoSignature, type TodoItem, type TodoList } from "@shared/chat/todoList";

export interface TodoChipSummary {
  done: number;
  total: number;
  hasWarning: boolean;
  warnText: string | null;
  warningItems: TodoItem[];
  current: TodoItem | undefined;
  /** ⚠ 付き一覧を「隠す」ときに localStorage の todoHidden へ覚える印（非 failed 項目が残らなければ ""） */
  remainingSignatureAfterHide: string;
}

/** ピルの件数・注意の文言・進行中の文と、「この一覧を隠す」で隠す対象をまとめる */
export function todoChipSummary(list: TodoList, visibility: "full" | "done" | "carried"): TodoChipSummary {
  const countable = list.items.filter((t) => t.status !== "cancelled");
  const done = countable.filter((t) => t.status === "completed").length;
  const total = countable.length;
  const failedInItems = countable.filter((t) => t.status === "failed");
  const carriedCount = list.carriedFailed.length;
  const warningItems = visibility === "carried" ? [...list.carriedFailed] : [...failedInItems, ...list.carriedFailed];

  let warnText: string | null = null;
  if (visibility === "carried") {
    warnText = `前の作業で ${carriedCount} 件`;
  } else if (failedInItems.length > 0 && carriedCount > 0) {
    warnText = `${failedInItems.length} 件できなかった・前の作業 ${carriedCount} 件`;
  } else if (failedInItems.length > 0) {
    warnText = `${failedInItems.length} 件できなかった`;
  } else if (carriedCount > 0) {
    warnText = `前の作業で ${carriedCount} 件`;
  }

  const remaining = list.items.filter((t) => t.status !== "failed");
  const hasRemainingCountable = remaining.some((t) => t.status !== "cancelled");

  return {
    done,
    total,
    hasWarning: warningItems.length > 0,
    warnText,
    warningItems,
    current: visibility === "carried" ? undefined : list.items.find((t) => t.status === "in_progress"),
    remainingSignatureAfterHide: hasRemainingCountable ? todoSignature(remaining) : "",
  };
}

/** 「直すよう頼む」を押したときに入力欄へ入れる依頼文 */
export const askToFixPrompt = (content: string): string =>
  `「${content}」ができていません。原因を調べて、できるようにしてください。`;

/** ToDo 項目への手動の操作を送る API の形にそろえる */
export const resolutionTarget = (item: TodoItem, resolution: TodoResolution): TodoResolutionInput => ({
  session_id: item.sessionId,
  item_id: item.itemId,
  content: item.content,
  resolution,
});
