// タスクの頼み方の店（task_prompts）。行があるのは既定から変えた種類だけ（消すと既定に戻る）。キーがプロジェクトと種類の組なので、表の定義（table）でなく文で読み書きする
import type { DatabaseSync } from "node:sqlite";
import { isTaskPromptKind, type TaskPromptKind } from "@shared/tasks/prompts";

export function createTaskPromptStore(db: DatabaseSync) {
  return {
    /** 変えた種類の文（知らない種類の行は読まない。種類を減らしても残った行で壊れないように） */
    saved(projectId: number): Map<TaskPromptKind, string> {
      const saved = new Map<TaskPromptKind, string>();
      for (const row of db.prepare("SELECT kind, text FROM task_prompts WHERE project_id = ?").all(projectId)) {
        const kind = String(row.kind);
        if (isTaskPromptKind(kind)) saved.set(kind, String(row.text));
      }
      return saved;
    },
    /** 変える（null なら行を消して既定に戻す） */
    set(projectId: number, kind: TaskPromptKind, text: string | null): void {
      if (text === null) db.prepare("DELETE FROM task_prompts WHERE project_id = ? AND kind = ?").run(projectId, kind);
      else db.prepare("INSERT INTO task_prompts (project_id, kind, text) VALUES (?, ?, ?) ON CONFLICT (project_id, kind) DO UPDATE SET text = excluded.text").run(projectId, kind, text);
    },
  };
}
