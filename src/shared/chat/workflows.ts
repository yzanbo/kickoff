// ワークフローの記録（workflow の行）の読み方: 数え方・続きから再開できるか・まとめて再開するもの。画面のボタンも、コアの再開も、ここだけで判断する
import { providerCan } from "@shared/ai/providers";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import type { ChatEvent } from "./chatEvent";
import type { Chat } from "./types";

/** サブエージェントの数の内訳 */
interface WorkflowCounts {
  total: number;
  done: number;
  failed: number;
  /** ワークフローが終わったのに、終わっていないもの */
  stopped: number;
  running: number;
}

/** サブエージェントを数える。終わったワークフローで動いているまま残ったものは、停止と数える（終わりの知らせが来ないため） */
export function countsOf(run: Pick<WorkflowRunData, "status" | "agents">): WorkflowCounts {
  const of = (state: WorkflowRunData["agents"][number]["state"]) => run.agents.filter((a) => a.state === state).length;
  const left = of("running");
  const running = run.status === "running" ? left : 0;
  return { total: run.agents.length, done: of("done"), failed: of("failed"), stopped: left - running, running };
}

/** もう再開した（同じ Run ID の、もっと新しい行がある）。runs はチャットのワークフロー全部（始まった順） */
export function resumedAlready(run: WorkflowRunData, runs: readonly WorkflowRunData[]): boolean {
  const at = runs.findIndex((r) => r.task_id === run.task_id);
  return run.run_id !== null && runs.slice(at + 1).some((r) => r.run_id === run.run_id);
}

/**
 * 続きから再開できるか: やり残しがあり、再開に要るものがそろい、始めたときの会話が続いていて、まだ再開していない。
 * 会話が替わった（分岐・巻き戻し・AI の切り替え）ものは、Claude Code が前の結果を見つけられない。runs はチャットのワークフロー全部（始まった順）
 */
export function resumable(run: WorkflowRunData, runs: readonly WorkflowRunData[], chat: Pick<Chat, "provider" | "session_id">): boolean {
  if (run.status === "running" || run.run_id === null || run.script === null) return false;
  if (!providerCan(chat.provider, "claude_code_tools") || run.session_id !== chat.session_id) return false;
  // 一部が失敗しても、全体は「完了」で終わる
  if (run.status === "completed" && run.agents.every((a) => a.state === "done")) return false;
  return !resumedAlready(run, runs);
}

/**
 * まとめて再開するもの（自動の再開・起動時と使用枠の確かめ・再試行）: 止まった作業で始まり、再開できるもの。
 * - 最後の作業が最後まで終わっていれば、何も選ばない（一部の失敗を勝手に再開しない）
 * - その前の作業も通信の切断か使用枠の上限で終わっていれば、そこで止まったものも含める（続けて切れても漏れないように）
 * - 1 件だけ止めたもの（stopped）は、やめたつもりのものなので含めない
 * events は workflow と result の記録（古い順。ほかの種類が混ざってもよい）
 */
export function workflowsToResume(events: readonly ChatEvent[], chat: Pick<Chat, "provider" | "session_id">): WorkflowRunData[] {
  const results = events.filter((e) => e.type === "result");
  const last = results.pop();
  if (!last || last.data.status === "completed") return [];
  while (results.at(-1)?.data.network || results.at(-1)?.data.usage_limit) results.pop();
  const since = results.at(-1)?.id ?? 0;
  const rows = events.filter((e) => e.type === "workflow");
  const runs = rows.map((e) => e.data);
  return rows.filter((e) => e.id > since && e.data.status !== "stopped" && resumable(e.data, runs, chat)).map((e) => e.data);
}

/** 終わった数（成功と失敗）と全体の数 */
export function workflowProgressOf(run: Pick<WorkflowRunData, "status" | "agents">): { done: number; total: number } {
  const { total, done, failed } = countsOf(run);
  return { done: done + failed, total };
}

/** 名前と進み（「全画面の不具合を調べる・4 / 6 終了」。サブエージェントの数が分からなければ名前だけ） */
export const workflowLabel = ({ name, done, total }: { name: string; done: number; total: number }): string => (total > 0 ? `${name}・${done} / ${total} 終了` : name);

/** 作業の終わりとともに止まったワークフローのお知らせ。再開のボタンの出ない画面（スマホ）でも通じる文にする */
export function stoppedWorkflowsNotice(runs: readonly WorkflowRunData[]): string {
  return `ワークフロー ${runs.length} 件（${runs.map((run) => workflowLabel({ name: run.name, ...workflowProgressOf(run) })).join("、")}）は、作業の終わりとともに止まりました。`;
}
