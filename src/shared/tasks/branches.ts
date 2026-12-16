// タスクの新しいワークツリーのブランチの名前（「タスクを実行する」の欄の初めの名前・接頭辞の候補と既定・AI に考えてもらった案）。
// 既定は task/0095（どのタスクのブランチか分かるように）。ワークツリーが使っている名前とは重ねない
import { formatTaskNumber } from "@shared/chat/chatTask";

/** ブランチ名接頭辞の固定候補（これに加えて null = 「なし」を選べる） */
export const TASK_BRANCH_PREFIXES = ["task/", "feature/", "fix/", "hotfix/", "refactor/", "docs/", "test/", "chore/"] as const;
export type TaskBranchPrefix = (typeof TASK_BRANCH_PREFIXES)[number];
/** 選択値（8 候補または「なし」= null） */
export type TaskBranchPrefixChoice = TaskBranchPrefix | null;

/** プロジェクトごとのブランチ名接頭辞の固定設定 */
export interface TaskBranchSettings {
  default_prefix: TaskBranchPrefixChoice;
  ai_can_edit_prefix: boolean;
}

/** 未設定プロジェクトの既定値（task/ かつ AI 編集可） */
export const DEFAULT_TASK_BRANCH_SETTINGS: TaskBranchSettings = {
  default_prefix: "task/",
  ai_can_edit_prefix: true,
};

/** 8 候補のいずれかか */
export function isTaskBranchPrefix(value: unknown): value is TaskBranchPrefix {
  return typeof value === "string" && (TASK_BRANCH_PREFIXES as readonly string[]).includes(value);
}

/** 8 候補または null（「なし」）か */
export function isTaskBranchPrefixChoice(value: unknown): value is TaskBranchPrefixChoice {
  return value === null || isTaskBranchPrefix(value);
}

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
