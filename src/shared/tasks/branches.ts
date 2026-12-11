// タスクの新しいワークツリーのブランチの名前（「タスクを実行する」の欄の初めの名前と、AI に考えてもらった案）。
// 頭はどれも task/0095（どのタスクのブランチか分かるように）。ワークツリーが使っている名前とは重ねない
import { formatTaskNumber } from "@shared/chat/chatTask";

/** 初めの名前（task/0095） */
export const taskBranchBase = (number: number): string => `task/${formatTaskNumber(number)}`;

/**
 * AI の案（英語の小文字・数字・ハイフンの部分。ai の askBranchSlug）からブランチの名前を作る（task/0095-<案>）。
 * 案が同じ番号で始まっていれば重ねない（AI が頭を付けて答えたとき）。案が空なら null
 */
export function aiTaskBranch(number: number, slug: string): string | null {
  const rest = slug.replace(new RegExp(`^0*${number}(?:-|$)`), "");
  return rest ? `${taskBranchBase(number)}-${rest}` : null;
}

/** ワークツリーが使っていない名前（使っていれば -2・-3…を付ける） */
export function unusedBranch(base: string, usedBranches: readonly (string | null)[]): string {
  const used = new Set(usedBranches);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
