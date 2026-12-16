import { providerCan } from "@shared/ai/providers";
import { PROVIDER_LABELS, type EffortLevel, type ProviderId } from "@shared/settings/types";
import { Field } from "@/foundation/ui/kit/Field";
import { isComposing } from "@/foundation/ui/lib/keys";
import { EFFORT_UNSET_LABEL, EffortOptions, ModelOptions } from "@/features/ai/ui";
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
  const provider = b.customProvider;
  const supportsModels = provider !== null && providerCan(provider, "models");
  const selectedModel = b.customModel ? b.customModels.find((m) => m.value === b.customModel) : undefined;

  return (
    <div className="task-branch-panel" role="region" aria-label="ブランチ名提案の詳細設定">
      <div className="task-branch-panel-section">
        <div className="task-branch-panel-grid">
          <Field label="提案に使う AI">
            <select
              aria-label="提案に使う AI"
              value={provider ?? ""}
              disabled={b.suggesting || b.askableProviders.length === 0}
              onChange={(e) => b.pickCustomProvider(e.target.value as ProviderId)}
            >
              {b.askableProviders.map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_LABELS[id]}
                </option>
              ))}
            </select>
          </Field>

          {supportsModels ? (
            <>
              <Field label="モデル">
                <select
                  aria-label="ブランチ名提案のモデル"
                  value={b.customModel ?? ""}
                  disabled={b.suggesting}
                  onChange={(e) => b.pickCustomModel(e.target.value || null)}
                >
                  <option value="">{b.loadingCustomModels && b.customModels.length === 0 ? "読み込み中…" : "AI の既定に任せる"}</option>
                  <ModelOptions models={b.customModels} value={b.customModel} />
                </select>
              </Field>
              <Field label="推論の深さ">
                <select
                  aria-label="ブランチ名提案の推論の深さ"
                  value={b.customEffort ?? ""}
                  disabled={b.suggesting}
                  onChange={(e) => b.setCustomEffort((e.target.value || null) as EffortLevel | null)}
                >
                  <option value="">{EFFORT_UNSET_LABEL}</option>
                  <EffortOptions model={selectedModel} models={b.customModels} />
                </select>
              </Field>
            </>
          ) : (
            <p className="muted small task-branch-panel-default-note">モデル・推論の深さ: AI の既定に任せる</p>
          )}
        </div>

        <Field label="ブランチ名の指示">
          <input
            type="text"
            aria-label="ブランチ名の指示"
            placeholder="例: feature/ で始めて"
            value={b.instruction}
            disabled={b.suggesting}
            onChange={(e) => b.setInstruction(e.target.value)}
            onKeyDown={(e) => {
              // 日本語入力の変換を確定する Enter では提案しない（書きかけの指示のまま問い合わせない）
              if (e.key !== "Enter" || isComposing(e)) return;
              e.preventDefault();
              b.suggestCustom();
            }}
          />
        </Field>

        <div className="task-branch-panel-actions">
          <button
            type="button"
            className="btn"
            data-size="sm"
            disabled={b.suggesting || provider === null}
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
