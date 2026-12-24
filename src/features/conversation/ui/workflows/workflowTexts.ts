// ワークフローの表示の計算（純粋）: 終わりの 1 行の文・中のサブエージェントの段階ごとの組
import type { WorkflowAgent, WorkflowRunData } from "@shared/ai/workflowRun";
import { agentStateIn, countsOf } from "@shared/chat/workflows";
import { formatDuration } from "@/foundation/ui/lib/time";

type AgentState = ReturnType<typeof agentStateIn>;

export const AGENT_STATE_LABELS: Record<AgentState, string> = { running: "実行中", done: "成功", failed: "失敗", stopped: "停止" };

/** 段階ごとの組（phase が null の組は、段階を分けないもの・段階の分からないもの） */
export interface WorkflowPhaseGroup {
  phase: string | null;
  agents: { agent: WorkflowAgent; state: AgentState }[];
}

/** サブエージェントを段階ごとに分ける（段階は初めに出てきた順、中は始まった順） */
export function phaseGroupsOf(run: Pick<WorkflowRunData, "status" | "agents">): WorkflowPhaseGroup[] {
  const groups = new Map<string | null, WorkflowPhaseGroup>();
  for (const agent of run.agents) {
    const group = groups.get(agent.phase) ?? { phase: agent.phase, agents: [] };
    groups.set(agent.phase, group);
    group.agents.push({ agent, state: agentStateIn(run, agent) });
  }
  return [...groups.values()];
}

/** 終わりの 1 行（「ワークフロー「点検」が終わりました（6 件: 成功 4・失敗 1・停止 1・3分20秒）」。数や時間が分からなければ省く） */
export function workflowEndText(run: WorkflowRunData): string {
  const verb = run.status === "completed" ? "終わりました" : run.status === "failed" ? "失敗しました" : "止まりました";
  const { total, done, failed, stopped } = countsOf(run);
  const counts = [`成功 ${done}`, failed > 0 && `失敗 ${failed}`, stopped > 0 && `停止 ${stopped}`].filter(Boolean).join("・");
  const details = [total > 0 && `${total} 件: ${counts}`, run.duration_ms !== null && formatDuration(run.duration_ms)].filter(Boolean).join("・");
  return `ワークフロー「${run.name}」が${verb}${details ? `（${details}）` : ""}`;
}
