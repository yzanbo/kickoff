import { PROVIDERS, providerCan } from "@shared/ai/providers";
import { PROVIDER_IDS, PROVIDER_LABELS, type EffortLevel, type ProviderId } from "@shared/settings/types";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import {
  EFFORT_UNSET_LABEL,
  EffortOptions,
  ModelOptions,
  providerDefaultModelLabel,
  providerPickBlock,
  statusOf,
} from "@/features/ai/ui";
import type { TaskChatAiOptionsState } from "./useTaskChatAiOptions";

/**
 * タスク詳細の全入口で使う「作業するチャットの AI」設定欄（AI・モデル・推論の深さ・対応モデルのファストモード）。
 * 権限モードは扱わず、表記は「推論の深さ」に統一する
 */
export function TaskChatAiField({ ai }: { ai: TaskChatAiOptionsState }) {
  const supportsModels = providerCan(ai.provider, "models");
  const fastHelp =
    ai.fastSupport === "loading"
      ? "モデルの対応状況を確認中です"
      : ai.fastSupport === "unknown"
        ? "このモデルの対応状況を確認できないため操作できません"
        : (PROVIDERS[ai.provider].fastModeNote ?? undefined);

  return (
    <fieldset className="task-start-field task-chat-ai-field">
      <legend className="field-label">作業するチャットの AI</legend>
      <div className="task-chat-ai-grid">
        {ai.isNew ? (
          <Field label="AI">
            <select
              aria-label="作業するチャットの AI"
              value={ai.provider}
              onChange={(e) => ai.setProvider(e.target.value as ProviderId)}
            >
              {PROVIDER_IDS.map((id) => {
                const reason = id === ai.provider ? null : providerPickBlock(id, statusOf(ai.statuses, id));
                return (
                  <option key={id} value={id} disabled={reason !== null} title={reason ?? undefined}>
                    {PROVIDER_LABELS[id]}
                    {reason ? "（未対応）" : ""}
                  </option>
                );
              })}
            </select>
          </Field>
        ) : (
          <p className="muted small task-chat-ai-provider-note">
            AI: {PROVIDER_LABELS[ai.provider]}
          </p>
        )}

        {supportsModels ? (
          <Field label="モデル">
            <select
              aria-label="作業するチャットのモデル"
              value={ai.model ?? ""}
              onChange={(e) => ai.setModel(e.target.value || null)}
            >
              {ai.provider !== "claude" ? (
                <option value="">
                  {ai.loadingModels && ai.models.length === 0 ? "読み込み中…" : providerDefaultModelLabel(ai.provider, ai.models)}
                </option>
              ) : (
                ai.model === null && <option value="">{ai.loadingModels ? "読み込み中…" : "AI の既定"}</option>
              )}
              <ModelOptions models={ai.models} value={ai.model} />
            </select>
          </Field>
        ) : (
          <p className="muted small task-chat-ai-note">モデル: AI の既定に任せる</p>
        )}

        <Field label="推論の深さ">
          <select
            aria-label="作業するチャットの推論の深さ"
            value={ai.effort ?? ""}
            onChange={(e) => ai.setEffort((e.target.value || null) as EffortLevel | null)}
          >
            <option value="">{EFFORT_UNSET_LABEL}</option>
            <EffortOptions model={ai.currentModel} models={ai.models} />
          </select>
        </Field>
      </div>

      {ai.showFastMode && (
        <CheckField
          className="task-chat-ai-fast"
          label="ファストモードを使う"
          checked={ai.fastMode}
          disabled={ai.fastSupport !== "supported"}
          help={fastHelp}
          onChange={(on) => ai.setFastMode(on)}
        />
      )}
    </fieldset>
  );
}
