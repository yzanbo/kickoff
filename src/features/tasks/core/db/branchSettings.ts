// プロジェクトごとのタスク用ブランチ名接頭辞の固定設定の店（task_branch_settings）。未保存のプロジェクトは既定値（task/・AI編集可）を返す
import type { DatabaseSync } from "node:sqlite";
import { DEFAULT_TASK_BRANCH_SETTINGS, isTaskBranchPrefixChoice, type TaskBranchSettings } from "@shared/tasks/branches";
import { tx } from "@/foundation/core/db/tx";
import { taskBranchSettingsTable } from "@/features/tasks/core/tables";

export function createTaskBranchSettingsStore(db: DatabaseSync) {
  const table = taskBranchSettingsTable.on(db);
  return {
    /** プロジェクトの現在の接頭辞固定設定（未保存なら既定値） */
    get(projectId: number): TaskBranchSettings {
      const row = table.get(projectId);
      if (!row) return { ...DEFAULT_TASK_BRANCH_SETTINGS };
      return {
        default_prefix: isTaskBranchPrefixChoice(row.default_prefix) ? row.default_prefix : DEFAULT_TASK_BRANCH_SETTINGS.default_prefix,
        ai_can_edit_prefix: row.ai_can_edit_prefix,
      };
    },
    /** プロジェクトの接頭辞固定設定を保存する */
    set(projectId: number, settings: TaskBranchSettings): TaskBranchSettings {
      return tx(db, () => {
        if (table.get(projectId)) {
          table.update(projectId, {
            default_prefix: settings.default_prefix,
            ai_can_edit_prefix: settings.ai_can_edit_prefix,
          });
        } else {
          table.insert({
            project_id: projectId,
            default_prefix: settings.default_prefix,
            ai_can_edit_prefix: settings.ai_can_edit_prefix,
          });
        }
        return this.get(projectId);
      });
    },
  };
}
