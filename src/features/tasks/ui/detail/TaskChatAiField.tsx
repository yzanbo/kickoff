import "./TaskChatAiField.css";
import { Fragment, useId } from "react";
import { PROVIDERS, providerCan } from "@shared/ai/providers";
import { PROVIDER_IDS, PROVIDER_LABELS, type EffortLevel, type ProviderId } from "@shared/settings/types";
import { cx } from "@/foundation/ui/lib/cx";
import { CheckField, Field } from "@/foundation/ui/kit/Field";
import { EFFORT_UNSET_LABEL, EffortOptions, ModelOptions, providerPickBlock, statusOf } from "@/features/ai/ui";
import { DetailsToggle } from "./DetailsToggle";
import { unsetModelLabelOf } from "./taskChatAiModel";
import type { TaskChatAiOptionsState } from "./useTaskChatAiOptions";

/**
 * タスク詳細の全入口で使う「頼むチャットの AI」（新しいチャットなら「新しいチャットの AI」）の欄。
 * 初めは閉じて、見出しの下にまとめ（AI · モデル · 推論の深さ［· ファストモード］）を 1 行で出し、［∨］で AI・モデル・推論の深さ・
 * 対応モデルのファストモードの欄を開く。開いている間はまとめを出さない（すぐ下の欄と同じ値が 2 回並び、ポップオーバーが長くなるため）。
 * 権限モードは扱わず、表記は「推論の深さ」に統一する。
 * disabled（どのチャットも選べないレビュー）のときは灰色にして中の欄を押せなくするが、開いたまま閉じられなくならないよう［∨］は押せるまま
 * （［∨］を押せなくする fieldset の外に置く）。fieldset は中の欄をまとめて押せなくするためだけに使い、名前を付けない
 * （名前は外の role="group" が持つ。同じ名前のグループを 2 重にすると、読み上げで 2 回読まれるため）
 */
export function TaskChatAiField({ ai, disabled = false }: { ai: TaskChatAiOptionsState; disabled?: boolean }) {
  const headingId = useId();
  const who = ai.isNew ? "新しいチャット" : "頼むチャット";
  const heading = `${who}の AI`;

  return (
    <div className={cx("task-start-field task-chat-ai-field", disabled && "disabled")} role="group" aria-labelledby={headingId}>
      <div className="task-chat-ai-head">
        <span id={headingId} className="field-label">
          {heading}
        </span>
        <DetailsToggle open={ai.open} label={`${heading} の設定`} onToggle={ai.toggleOpen} />
      </div>
      {!ai.open && (
        <p className="small task-chat-ai-summary">
          {ai.summary.map((part, i) => (
            <Fragment key={i}>
              {i > 0 && " · "}
              <span className={part.changed ? "task-chat-ai-changed" : undefined}>{part.text}</span>
            </Fragment>
          ))}
        </p>
      )}
      {ai.showNote && <p className="small task-chat-ai-change-note">送るとこのチャットの設定も変わります（作業中なら、送信待ちから始まったとき）</p>}
      {ai.open && (
        <fieldset className="task-chat-ai-body" disabled={disabled}>
          <TaskChatAiInputs ai={ai} who={who} />
        </fieldset>
      )}
    </div>
  );
}

/** 開いた AI の欄の中身（AI・モデル・推論の深さ・ファストモード） */
function TaskChatAiInputs({ ai, who }: { ai: TaskChatAiOptionsState; who: string }) {
  const supportsModels = providerCan(ai.provider, "models");
  const fastHelp =
    ai.fastSupport === "loading"
      ? "モデルの対応状況を確認中です"
      : ai.fastSupport === "unknown"
        ? "このモデルの対応状況を確認できないため操作できません"
        : (PROVIDERS[ai.provider].fastModeNote ?? undefined);

  return (
    <>
      <div className="task-chat-ai-grid">
        {ai.isNew ? (
          <Field label="AI">
            <select aria-label={`${who}の AI`} value={ai.provider} onChange={(e) => ai.setProvider(e.target.value as ProviderId)}>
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
          <p className="muted small task-chat-ai-provider-note">AI: {PROVIDER_LABELS[ai.provider]}</p>
        )}

        {supportsModels ? (
          <Field label="モデル">
            <select aria-label={`${who}のモデル`} value={ai.model ?? ""} onChange={(e) => ai.setModel(e.target.value || null)}>
              {(ai.provider !== "claude" || ai.model === null) && <option value="">{unsetModelLabelOf(ai.provider, ai.models, ai.loadingModels)}</option>}
              <ModelOptions models={ai.models} value={ai.model} />
            </select>
          </Field>
        ) : (
          <p className="muted small task-chat-ai-note">モデル: AI の既定に任せる</p>
        )}

        <Field label="推論の深さ">
          <select
            aria-label={`${who}の推論の深さ`}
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
    </>
  );
}
