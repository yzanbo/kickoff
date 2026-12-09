// 受け箱の候補の状態の店（inbox_items）。行があるのは済・取消にした（戻した）候補だけ。パスは受け箱からの相対
import type { DatabaseSync } from "node:sqlite";
import type { InboxState } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { inboxItemsTable } from "@/features/tasks/core/schema";

export type InboxRow = ReturnType<ReturnType<typeof inboxItemsTable.on>["list"]>[number];

export function createInboxStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const rows = inboxItemsTable.on(db);
  const get = (projectId: number, path: string): InboxRow | undefined => rows.one("project_id = ? AND path = ?", [projectId, path]);
  return {
    get,
    list: (projectId: number): InboxRow[] => rows.list("project_id = ?", [projectId]),
    /** 状態を変える（reason が undefined なら前の理由を残す。戻しても理由は消さず、次に取消にするときの下書きにする） */
    set(projectId: number, path: string, state: InboxState, reason?: string): InboxRow {
      const now = clock.iso();
      const current = get(projectId, path);
      if (current) return rows.update(current.id, { state, state_changed_at: now, ...(reason !== undefined ? { cancel_reason: reason } : {}) });
      return rows.insert({ project_id: projectId, path, state, cancel_reason: reason ?? null, state_changed_at: now });
    },
    /** 候補（フォルダならその中のもの）の行を消す（ゴミ箱へ入れた・タスクにした） */
    removeUnder(projectId: number, path: string): void {
      for (const r of rows.list("project_id = ?", [projectId])) if (r.path === path || r.path.startsWith(`${path}/`)) rows.remove(r.id);
    },
    /** 候補を動かしたあと、行を付け替える（フォルダならその中のもの） */
    move(projectId: number, from: string, to: string): void {
      for (const r of rows.list("project_id = ?", [projectId])) {
        const next = r.path === from ? to : r.path.startsWith(`${from}/`) ? `${to}${r.path.slice(from.length)}` : null;
        if (next !== null && !get(projectId, next)) rows.update(r.id, { path: next });
      }
    },
  };
}
