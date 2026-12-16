import { DEFAULT_TASK_BRANCH_SETTINGS, TASK_BRANCH_PREFIXES, type TaskBranchPrefixChoice, type TaskBranchSettings } from "@shared/tasks/branches";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { Field } from "@/foundation/ui/kit/Field";
import { ResultMessage } from "@/foundation/ui/kit/SaveActions";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskBranchSettings, useTaskBranchSettings } from "@/features/tasks/ui/stores";

/** 「なし」（接頭辞を付けない）を表す select の値と表示文言 */
export const BRANCH_PREFIX_NONE_VALUE = "";
export const BRANCH_PREFIX_NONE_LABEL = "なし";

/** select の値から接頭辞選択値へ変換する */
export function parseBranchPrefixValue(raw: string): TaskBranchPrefixChoice {
  return raw === BRANCH_PREFIX_NONE_VALUE ? null : (raw as TaskBranchPrefixChoice);
}

/**
 * プロジェクトのタスク用ブランチ名接頭辞の固定設定（既定の接頭辞・AI編集可／AI編集不可）。
 * プロジェクト設定（⚙）の「タスク」節とタスク詳細の［∨］の双方で同じストアと API を使って編集する
 */
export function TaskBranchSettingsFields({
  projectId,
  compact = false,
  onSaved,
}: {
  projectId: number;
  compact?: boolean;
  onSaved?: (saved: TaskBranchSettings) => void;
}) {
  const { data, error: loadError } = useTaskBranchSettings(projectId);
  const current = data ?? DEFAULT_TASK_BRANCH_SETTINGS;
  const save = useAction<"save">();
  const saving = save.busy !== null;

  const update = (patch: Partial<TaskBranchSettings>) => {
    const next: TaskBranchSettings = { ...current, ...patch };
    void save.run(
      "save",
      async () => {
        const saved = await tasksApi("PUT /api/projects/:projectId/task-branch-settings", {
          params: { projectId },
          body: next,
        });
        putTaskBranchSettings(projectId, saved);
        onSaved?.(saved);
      },
      { done: "保存しました" },
    );
  };

  return (
    <div className={compact ? "task-branch-defaults compact" : "form task-branch-defaults"}>
      <Field label="既定の接頭辞">
        <select
          aria-label="既定の接頭辞"
          value={current.default_prefix ?? BRANCH_PREFIX_NONE_VALUE}
          disabled={saving}
          onChange={(e) => update({ default_prefix: parseBranchPrefixValue(e.target.value) })}
        >
          {TASK_BRANCH_PREFIXES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
          <option value={BRANCH_PREFIX_NONE_VALUE}>{BRANCH_PREFIX_NONE_LABEL}</option>
        </select>
      </Field>
      <Field label="AI による接頭辞の変更">
        <select
          aria-label="AI による接頭辞の変更"
          value={current.ai_can_edit_prefix ? "editable" : "locked"}
          disabled={saving}
          onChange={(e) => update({ ai_can_edit_prefix: e.target.value === "editable" })}
        >
          <option value="editable">AI編集可（内容や指示に合わせて提案）</option>
          <option value="locked">AI編集不可（選んだ接頭辞に固定）</option>
        </select>
      </Field>
      {(save.result || loadError) && (
        <div className="task-branch-defaults-status">
          <ResultMessage result={save.result ?? (loadError ? { kind: "error", text: loadError } : undefined)} />
        </div>
      )}
    </div>
  );
}
