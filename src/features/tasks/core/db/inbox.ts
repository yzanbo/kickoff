// 受け箱の候補の状態の店（inbox_items）。行があるのは済・取消にした（戻した）候補だけ。パスは受け箱からの相対
import type { DatabaseSync } from "node:sqlite";
import { isUnder } from "@shared/foundation/path";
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
    /** 候補（フォルダならその中のもの。"" は受け箱ごと）の行を消す（ゴミ箱へ入れた・受け箱の外へ動かした・タスクにした） */
    removeUnder(projectId: number, path: string): void {
      for (const r of rows.list("project_id = ?", [projectId])) if (isUnder(r.path, path)) rows.remove(r.id);
    },
    /**
     * 候補（フォルダならその中のもの。"" は受け箱ごと）をほかのプロジェクトの受け箱へ動かしたあと、行を行き先へ写す（済・取消と理由・変えた時刻。
     * 行き先に同じパスの行があれば上書き）。元の行は呼ぶ側が消す
     */
    transfer(fromProjectId: number, from: string, toProjectId: number, to: string): void {
      for (const r of rows.list("project_id = ?", [fromProjectId])) {
        if (!isUnder(r.path, from)) continue;
        const rest = from === "" ? r.path : r.path.slice(from.length + 1);
        const path = r.path === from ? to : to === "" ? rest : `${to}/${rest}`;
        const values = { state: r.state, cancel_reason: r.cancel_reason, state_changed_at: r.state_changed_at };
        const current = get(toProjectId, path);
        if (current) rows.update(current.id, values);
        else rows.insert({ project_id: toProjectId, path, ...values });
      }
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
