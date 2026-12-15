// ToDo の状態（共通の 5 つと、各 AI の呼び出し・TaskUpdate の値の読み替え）と表示名（ToDo の一覧とツールの行の文が同じものを使う）

export const TODO_STATUSES = ["pending", "in_progress", "completed", "failed", "cancelled"] as const;
export type TodoStatus = (typeof TODO_STATUSES)[number];

/** ToDo の 1 項目の文の最大文字数（保存と手動解決 API の上限をそろえる） */
export const TODO_CONTENT_MAX = 2000;

/** 状態の表示名（TaskUpdate の deleted も。ツールの行の「→ 完了」や一覧の読み上げ・引き継ぎ文で使う） */
export const TODO_STATUS_LABELS: Record<TodoStatus | "deleted", string> = {
  pending: "未着手",
  in_progress: "作業中",
  completed: "完了",
  failed: "できなかった",
  cancelled: "取りやめ",
  deleted: "削除",
};

const STATUS_ALIASES: Record<string, TodoStatus> = {
  pending: "pending",
  in_progress: "in_progress",
  inProgress: "in_progress",
  completed: "completed",
  done: "completed",
  failed: "failed",
  blocked: "failed",
  cancelled: "cancelled",
  skipped: "cancelled",
};

/** 記録・各 AI の status を共通の 5 つの状態にそろえる（知らない値は未着手） */
export const todoStatusOf = (value: unknown): TodoStatus => (typeof value === "string" && Object.hasOwn(STATUS_ALIASES, value) ? STATUS_ALIASES[value] : "pending");

const CHECKLIST_LINE = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX\-~/])\]\s+(.+)$/;

/** Copilot の update_todo が渡す Markdown チェックリストから項目を読む（[x]/[X] だけ完了、[-]/[~]/[/] を含むほかは未着手） */
export function parseChecklistTodos(markdown: string): { content: string; status: TodoStatus }[] {
  const items: { content: string; status: TodoStatus }[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = CHECKLIST_LINE.exec(line);
    if (!match) continue;
    const content = match[2].trim();
    if (!content) continue;
    items.push({ content, status: match[1].toLowerCase() === "x" ? "completed" : "pending" });
  }
  return items;
}
