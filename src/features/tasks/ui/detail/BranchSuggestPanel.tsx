import { AskPickFields } from "@/features/ai/ui";
import { TaskBranchSettingsFields } from "@/features/tasks/ui/settings/TaskBranchSettingsFields";
import type { BranchSuggestState } from "./useBranchSuggest";

/**
 * ブランチ名の［∨］詳細設定パネル:
 * 今回の提案に使う AI・モデル・推論の深さ・ブランチ名の指示と［この設定で提案］、およびプロジェクト既定の接頭辞固定設定を並べる
 */
export function BranchSuggestPanel({
  b,
  projectId,
  common,
}: {
  b: BranchSuggestState;
  projectId: number;
  common: boolean;
}) {
  return (
    <div className="task-branch-panel" role="region" aria-label="ブランチ名提案の詳細設定">
      <div className="task-branch-panel-section">
        <AskPickFields
          s={b.ask}
          purpose="ブランチ名提案"
          aiLabel="提案に使う AI"
          instructionLabel="ブランチ名の指示"
          instructionPlaceholder="例: feature/ で始めて"
          disabled={b.suggesting}
          onSubmit={b.suggestCustom}
        />

        <div className="task-branch-panel-actions">
          <button
            type="button"
            className="btn"
            data-size="sm"
            disabled={b.suggesting || b.ask.provider === null}
            aria-busy={b.suggesting || undefined}
            onClick={b.suggestCustom}
          >
            {b.suggesting ? "考えています…" : "この設定で提案"}
          </button>
        </div>
      </div>

      {!common && (
        <div className="task-branch-panel-defaults">
          <span className="field-label">プロジェクト既定の接頭辞設定</span>
          <TaskBranchSettingsFields projectId={projectId} compact onSaved={b.onProjectSettingsSaved} />
        </div>
      )}
    </div>
  );
}
