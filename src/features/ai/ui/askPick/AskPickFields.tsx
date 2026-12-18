import "./AskPickFields.css";
import { providerCan } from "@shared/ai/providers";
import { PROVIDER_LABELS, type EffortLevel, type ProviderId } from "@shared/settings/types";
import { Field } from "@/foundation/ui/kit/Field";
import { isComposing } from "@/foundation/ui/lib/keys";
import { EFFORT_UNSET_LABEL, EffortOptions, ModelOptions } from "@/features/ai/ui/options/AiOptions";
import type { AskPickState } from "./useAskPick";

export interface AskPickFieldsProps {
  s: AskPickState;
  /** 何に使うかの名前（「ブランチ名提案」「要約」）。欄の読み上げの名前に付ける */
  purpose: string;
  /** AI の欄の見出し（「提案に使う AI」など） */
  aiLabel: string;
  /** 指示の欄の見出しと例の文 */
  instructionLabel: string;
  instructionPlaceholder: string;
  /** 指示の欄の字数の上限（ルートが断る長さ。省けば上限なし） */
  instructionMaxLength?: number;
  disabled: boolean;
  /** 指示の欄で Enter を押したとき */
  onSubmit: () => void;
}

/** 1 回だけ AI に聞くときの「AI・モデル・推論の深さ・指示」の欄（押すボタンは使う側が置く） */
export function AskPickFields({ s, purpose, aiLabel, instructionLabel, instructionPlaceholder, instructionMaxLength, disabled, onSubmit }: AskPickFieldsProps) {
  const supportsModels = s.provider !== null && providerCan(s.provider, "models");
  const selectedModel = s.model ? s.models.find((m) => m.value === s.model) : undefined;

  return (
    <>
      <div className="ask-pick-grid">
        <Field label={aiLabel}>
          <select
            aria-label={aiLabel}
            value={s.provider ?? ""}
            disabled={disabled || s.askableProviders.length === 0}
            onChange={(e) => s.pickProvider(e.target.value as ProviderId)}
          >
            {s.askableProviders.map((id) => (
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
                aria-label={`${purpose}のモデル`}
                value={s.model ?? ""}
                disabled={disabled}
                onChange={(e) => s.pickModel(e.target.value || null)}
              >
                <option value="">{s.loadingModels && s.models.length === 0 ? "読み込み中…" : "AI の既定に任せる"}</option>
                <ModelOptions models={s.models} value={s.model} />
              </select>
            </Field>
            <Field label="推論の深さ">
              <select
                aria-label={`${purpose}の推論の深さ`}
                value={s.effort ?? ""}
                disabled={disabled}
                onChange={(e) => s.setEffort((e.target.value || null) as EffortLevel | null)}
              >
                <option value="">{EFFORT_UNSET_LABEL}</option>
                <EffortOptions model={selectedModel} models={s.models} />
              </select>
            </Field>
          </>
        ) : (
          <p className="muted small ask-pick-default-note">モデル・推論の深さ: AI の既定に任せる</p>
        )}
      </div>

      <Field label={instructionLabel}>
        <input
          type="text"
          aria-label={instructionLabel}
          placeholder={instructionPlaceholder}
          maxLength={instructionMaxLength}
          value={s.instruction}
          disabled={disabled}
          onChange={(e) => s.setInstruction(e.target.value)}
          onKeyDown={(e) => {
            // 日本語入力の変換を確定する Enter では聞かない（書きかけの指示のまま問い合わせない）
            if (e.key !== "Enter" || isComposing(e)) return;
            e.preventDefault();
            onSubmit();
          }}
        />
      </Field>
    </>
  );
}
