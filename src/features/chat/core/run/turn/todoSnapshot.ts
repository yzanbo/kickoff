import { TODO_CONTENT_MAX, todoStatusOf } from "@shared/ai/todoStatus";
import type { TodoSnapshotItem, TodoUpdate } from "@shared/ai/turnEvents";

/** DB に残す直前の ToDo の写し */
export interface StoredTodoSnapshot {
  items: TodoSnapshotItem[];
  explanation?: string;
}

/** プロバイダーから届いた項目を共通の 5 状態と id（空は null）・説明にそろえる */
export function normalizeTodoItems(items: readonly TodoSnapshotItem[]): TodoSnapshotItem[] {
  return items.map((item) => {
    const id = typeof item.id === "string" && item.id.trim() !== "" ? item.id : null;
    const description = typeof item.description === "string" ? item.description.trim() : "";
    return {
      id,
      content: String(item.content ?? "").trim().slice(0, TODO_CONTENT_MAX),
      status: todoStatusOf(item.status),
      ...(description ? { description } : {}),
    };
  });
}

/** 変わった分だけ送る AI（Cursor の merge）のために、前の写しへ id（なければ文）で重ねる */
export function mergeTodoItems(prev: readonly TodoSnapshotItem[], incoming: readonly TodoSnapshotItem[]): TodoSnapshotItem[] {
  const next = prev.map((item) => ({ ...item }));
  for (const inc of incoming) {
    const index =
      inc.id !== null
        ? next.findIndex((p) => p.id === inc.id)
        : next.findIndex((p) => p.id === null && p.content === inc.content);
    if (index < 0) {
      next.push(inc);
      continue;
    }
    const current = next[index];
    next[index] = {
      ...inc,
      content: inc.content !== "" ? inc.content : current.content,
      ...(inc.description !== undefined ? { description: inc.description } : current.description !== undefined ? { description: current.description } : {}),
    };
  }
  return next;
}

/** 直前の写しと中身（項目の id・文・状態・説明と計画の説明）が完全に同じか */
export function sameTodoSnapshot(a: StoredTodoSnapshot, b: StoredTodoSnapshot): boolean {
  if ((a.explanation ?? undefined) !== (b.explanation ?? undefined)) return false;
  if (a.items.length !== b.items.length) return false;
  return a.items.every(
    (item, i) =>
      item.id === b.items[i].id &&
      item.content === b.items[i].content &&
      item.status === b.items[i].status &&
      item.description === b.items[i].description,
  );
}

/**
 * 届いた知らせを前の写しに重ね、記録に残すべきなら新しい写しを返す（初回が空・直前と完全に同じなら null）。
 * Copilot の todos_changed のたびに同じ一覧を読んでも索引が膨らまないようにする
 */
export function nextTodoSnapshot(prev: StoredTodoSnapshot | undefined, update: TodoUpdate): StoredTodoSnapshot | null {
  const normalized = normalizeTodoItems(update.items);
  const items = (update.merge ? mergeTodoItems(prev?.items ?? [], normalized) : normalized).filter((item) => item.content !== "");
  const explanation = (update.merge && update.explanation === undefined ? prev?.explanation : update.explanation?.trim()) || undefined;
  const next: StoredTodoSnapshot = { items, ...(explanation ? { explanation } : {}) };
  if (prev === undefined && next.items.length === 0) return null;
  if (prev !== undefined && sameTodoSnapshot(prev, next)) return null;
  return next;
}
