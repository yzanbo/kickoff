import "./workflows.css";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import { findModel } from "@shared/ai/models";
import { useModels } from "@/features/ai/ui";
import { AGENT_STATE_LABELS, phaseGroupsOf } from "./workflowTexts";

/** ワークフローの中のサブエージェントの一覧（段階ごとに、名前・モデル・状態）。動いている間の欄と、終わりの行の内訳で同じもの */
export function WorkflowAgents({ run }: { run: WorkflowRunData }) {
  // ワークフローを動かすのは Claude Code だけ（チャットの AI を切り替えたあとも、記録のモデルは Claude のもの）
  const models = useModels("claude");
  if (run.agents.length === 0) return <p className="workflow-agents muted">サブエージェントの様子は、まだ届いていません</p>;
  return (
    <div className="workflow-agents" role="group" aria-label={`ワークフロー「${run.name}」のサブエージェント`}>
      {phaseGroupsOf(run).map((group) => (
        <div key={group.phase ?? ""} className="workflow-phase">
          {group.phase !== null && <div className="workflow-phase-name">{group.phase}</div>}
          <ul>
            {group.agents.map(({ agent, state }, i) => (
              <li key={i} className="workflow-agent">
                <span className="workflow-agent-name" title={agent.label}>
                  {agent.label}
                </span>
                {agent.model !== null && <span className="workflow-agent-model">{findModel(models, agent.model)?.label ?? agent.model}</span>}
                <span className="workflow-agent-state" data-state={state}>
                  {AGENT_STATE_LABELS[state]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
