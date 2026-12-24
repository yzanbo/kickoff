import { workflowLaunchOf, workflowProgressOf, type SDKMessage, type WorkflowProgressItem } from "./wire";
import type { WorkflowAgent, WorkflowRunData } from "@shared/ai/workflowRun";

/** 名前の長さの上限（文字。スクリプトが付ける名前には上限がない） */
const NAME_MAX = 200;

const clip = (text: string) => text.slice(0, NAME_MAX);

/** 始まりの知らせから、ワークフローの呼び名（スクリプトの付けた名前がなければ説明の文）。裏の作業の一覧（background.ts）も同じ名前で出す */
export const workflowNameOf = (msg: { workflow_name?: string; description: string }): string => clip(msg.workflow_name || msg.description);

/** スクリプトの場所を、会話のフォルダ（会話の ID の名前のフォルダ）からの相対にする（その外なら null。会話を写すとフォルダごと変わるため、絶対パスでは持たない） */
function scriptIn(sessionId: string, scriptPath: string | null): string | null {
  const dir = `/${sessionId}/`;
  const at = scriptPath?.lastIndexOf(dir) ?? -1;
  if (!scriptPath || at < 0) return null;
  const relative = scriptPath.slice(at + dir.length);
  return relative && !relative.split("/").includes("..") ? relative : null;
}

/**
 * サブエージェントの状態。知らない状態は、動いているとみなす（終わったと言い切らない）。ワークフローと一緒に止まったものは失敗（error）で届くが、
 * 動いていたままにする（終わったワークフローで動いているまま残ったものは、数えるときに「停止」と読む。countsOf）
 */
const stateOf = ({ state, endedWithRun }: { state: string | null; endedWithRun: boolean }): WorkflowAgent["state"] => (state === "done" ? "done" : state === "error" && !endedWithRun ? "failed" : "running");

/** 1 回のワークフローの、途中経過の重ね方（番号ごと。知らせに全部が並ばなくても、前に届いたものを残す） */
interface Progress {
  phases: Map<number, string>;
  agents: Map<number, { agent: WorkflowAgent; phaseIndex: number | null }>;
}

function applyItems(progress: Progress, items: readonly WorkflowProgressItem[]): void {
  for (const item of items) {
    if (item.type === "phase") {
      progress.phases.set(item.index, clip(item.title));
      continue;
    }
    const phase = item.phaseTitle ?? (item.phaseIndex !== null ? (progress.phases.get(item.phaseIndex) ?? null) : null);
    progress.agents.set(item.index, {
      agent: { agent_id: item.agentId, label: clip(item.label), model: item.model, phase: phase === null ? null : clip(phase), state: stateOf(item) },
      phaseIndex: item.phaseIndex,
    });
  }
}

/** いまの段階: 始まったサブエージェントのうち、いちばん後ろの段階（段階の名前は、始まる前のものも先に並びうる） */
function currentPhase({ phases, agents }: Progress): string | null {
  let last: { index: number; phase: string | null } | null = null;
  for (const { agent, phaseIndex } of agents.values()) {
    if (phaseIndex !== null && (last === null || phaseIndex >= last.index)) last = { index: phaseIndex, phase: agent.phase };
  }
  return last ? last.phase : (phases.get(Math.min(...phases.keys())) ?? null);
}

/**
 * Claude Code の知らせから、ワークフロー 1 回ごとの様子をまとめる。変わりうる知らせのたびに丸ごと返す（関係のない知らせなら undefined。間引くのは受け取る側）。
 * 続きから再開するための ID と、スクリプトの場所は、task_* の知らせには載らず、Workflow ツールの結果だけにある（task_* の run_id は別の値なので読まない）
 */
export function createWorkflowTracker(): (msg: SDKMessage) => WorkflowRunData | undefined {
  const runs = new Map<string, { run: WorkflowRunData; progress: Progress }>();
  // ツールの結果が始まりの知らせより先に届いても合わせられるように、作業 ID ごとに覚える
  const launches = new Map<string, { run_id: string | null; scriptPath: string | null }>();
  const withLaunch = (run: WorkflowRunData): WorkflowRunData => {
    const launch = launches.get(run.task_id);
    return launch ? { ...run, run_id: launch.run_id, script: scriptIn(run.session_id, launch.scriptPath) } : run;
  };
  const update = (taskId: string, change: (run: WorkflowRunData) => WorkflowRunData, items: readonly WorkflowProgressItem[] = []): WorkflowRunData | undefined => {
    const held = runs.get(taskId);
    if (!held) return undefined;
    applyItems(held.progress, items);
    held.run = change({ ...held.run, phase: currentPhase(held.progress), agents: [...held.progress.agents].sort(([a], [b]) => a - b).map(([, a]) => a.agent) });
    return held.run;
  };
  return (msg) => {
    if (msg.type === "user") {
      const launch = workflowLaunchOf(msg);
      if (!launch) return undefined;
      launches.set(launch.taskId, { run_id: launch.runId, scriptPath: launch.scriptPath });
      return update(launch.taskId, withLaunch);
    }
    if (msg.type !== "system") return undefined;
    if (msg.subtype === "task_started" && msg.task_type === "local_workflow") {
      const run = withLaunch({
        task_id: msg.task_id,
        tool_use_id: msg.tool_use_id ?? null,
        name: workflowNameOf(msg),
        run_id: null,
        script: null,
        session_id: msg.session_id,
        status: "running",
        phase: null,
        agents: [],
        duration_ms: null,
      });
      runs.set(msg.task_id, { run, progress: { phases: new Map(), agents: new Map() } });
      return run;
    }
    if (msg.subtype === "task_progress") return update(msg.task_id, (run) => ({ ...run, duration_ms: msg.usage?.duration_ms ?? run.duration_ms }), workflowProgressOf(msg));
    // 再開したプロセスが前の実行の分を閉じた知らせは、始まりを知らないので update が受けないが、同じ ID を使い回しても閉じないよう先に捨てる
    if (msg.subtype === "task_notification" && msg.reason !== "unfinished_at_resume") {
      return update(msg.task_id, (run) => ({ ...run, status: msg.status, duration_ms: msg.usage?.duration_ms ?? run.duration_ms }), workflowProgressOf(msg));
    }
    return undefined;
  };
}
