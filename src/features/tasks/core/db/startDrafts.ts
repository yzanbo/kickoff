// 取りやめた予約の、頼むボタンのポップオーバーへ戻す内容の店（task_start_drafts）。キーがタスクとボタンの組なので、表の定義（table）でなく文で読み書きする
import type { DatabaseSync } from "node:sqlite";
import { isTaskPromptKind, type TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskStartDraft, TaskStartDrafts } from "@shared/tasks/startDraft";
import type { Clock } from "@/foundation/core/clock";

export function createStartDraftStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  return {
    /** タスクの、ボタンごとの内容（知らない種類の行は読まない） */
    of(taskId: number): TaskStartDrafts {
      const drafts: TaskStartDrafts = {};
      for (const row of db.prepare("SELECT kind, body FROM task_start_drafts WHERE task_id = ?").all(taskId)) {
        const kind = String(row.kind);
        if (isTaskPromptKind(kind)) drafts[kind] = JSON.parse(String(row.body)) as TaskStartDraft;
      }
      return drafts;
    },
    put(taskId: number, kind: TaskPromptKind, draft: TaskStartDraft): void {
      db.prepare(
        "INSERT INTO task_start_drafts (task_id, kind, body, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (task_id, kind) DO UPDATE SET body = excluded.body, created_at = excluded.created_at",
      ).run(taskId, kind, JSON.stringify(draft), clock.iso());
    },
    /** 捨てる（そのボタンで始めた・既定に戻した）。あったかを返す */
    clear: (taskId: number, kind: TaskPromptKind): boolean => db.prepare("DELETE FROM task_start_drafts WHERE task_id = ? AND kind = ?").run(taskId, kind).changes > 0,
  };
}
