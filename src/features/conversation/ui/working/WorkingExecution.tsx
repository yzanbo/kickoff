import type { ChatEvent } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import { EFFORT_LABELS, PERMISSION_LABELS, PROVIDER_LABELS, type EffortLevel, type PermissionMode } from "@shared/settings/types";
import { ProviderIcon, useModels } from "@/features/ai/ui";
import { modelDisplayName } from "@shared/ai/models";
import { cx } from "@/foundation/ui/lib/cx";
import { workingExecutionOf, type WorkingExecutionOptions } from "./executionSettings";

/** 作業中の行に、いまの実行に使われた選択を添える（入力欄の次回の選択とは分ける）。 */
export function WorkingExecution({ chat, events }: { chat: Chat; events: readonly ChatEvent[] }) {
  const models = useModels(chat.provider);
  const execution = workingExecutionOf(chat, events, models);
  const model = execution.model ? modelDisplayName(models, execution.model) : "既定";
  return <WorkingExecutionBadges execution={execution} model={model} />;
}

/** モデル一覧がまだない場合もモデル ID のまま出し、既定で実際の値が不明なら推測しない。 */
export function WorkingExecutionBadges({ execution, model }: { execution: WorkingExecutionOptions; model: string }) {
  const effort = execution.effort ? (EFFORT_LABELS[execution.effort as EffortLevel] ?? execution.effort) : "既定";
  const effortTitle = execution.effortSource === "actual" ? `推論の深さ: ${effort}`
    : execution.effort ? `推論の深さ: ${effort}（プロバイダーの通知または送信時の指定）` : "推論の深さ: 既定（実際の値は未通知）";
  const changed = execution.effortSource === "actual" && execution.effortPlanned != null && execution.effortPlanned !== execution.effort;
  const permission = PERMISSION_LABELS[execution.permission as PermissionMode] ?? execution.permission;
  return (
    <span className="working-execution" role="group" aria-label="今回の実行設定">
      <span className="working-execution-item" title="AI">
        <ProviderIcon provider={execution.provider} size={12} /> {PROVIDER_LABELS[execution.provider]}
      </span>
      <span className="working-execution-item" title={execution.model ? `モデル: ${execution.model}（プロバイダーの通知または送信時の指定）` : "モデル: プロバイダーの既定（実際のモデルは未通知）"}>モデル: {model}</span>
      {/* 実際の値を知らせる AI は、届くまで深さを出さない（送ったときの値を実際の値のように見せない） */}
      {execution.effortSource !== "pending" && (
        <span className={cx("working-execution-item", changed && "changed")} title={effortTitle}>
          推論: {effort}
        </span>
      )}
      <span className="working-execution-item" title={`権限モード: ${permission}`}>権限: {permission}</span>
      <span className="working-execution-item" title="ファストモードの指定。実際に適用されたかは作業中に分からないことがあります">
        {execution.fastRequested ? "Fast 指定" : "Fast 指定なし"}
      </span>
      {execution.ultracode && (
        <span className="working-execution-item" title="ultracode の指定。使われていないときは、作業の始めに会話の中で知らせます">
          ultracode
        </span>
      )}
    </span>
  );
}
