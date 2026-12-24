// ワークフローの記録（workflow の行）の読み方: 数え方・続きから再開できるか・まとめて再開するもの。画面のボタンも、コアの再開も、ここだけで判断する
import { providerCan } from "@shared/ai/providers";
import type { WorkflowAgent, WorkflowRunData } from "@shared/ai/workflowRun";
import type { ChatEvent, ChatEventOf } from "./chatEvent";
import type { ChatLive } from "./chatLive";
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

/** 作業の終わりの記録か。途中で足された失敗の知らせ（「いま」の指示を伝えられなかったなど）は、終わりと数えない */
const endsTurn = (e: ChatEvent): e is ChatEventOf<"result"> | ChatEventOf<"error"> => e.type === "result" || (e.type === "error" && e.data.turn_end === true);

/** 作業が、つながるのや使用枠が戻るのを待って続ける終わり方をしたか */
const waitsToContinue = (e: ChatEvent | undefined): boolean => e?.type === "result" && Boolean(e.data.network || e.data.usage_limit);

/**
 * まとめて再開するもの（自動の再開・起動時と使用枠の確かめ・再試行）: 止まった作業で始まり、再開できるもの。
 * - 最後の作業が最後まで終わっていれば、何も選ばない（一部の失敗を勝手に再開しない）
 * - その前の作業も通信の切断か使用枠の上限で終わっていれば、そこで止まったものも含める（続けて切れても漏れないように）
 * - 1 件だけ止めたもの（stopped）は、やめたつもりのものなので含めない
 * - その作業で再開を頼んだのに、再開しないまま終わったものも含める（AI に届く前に失敗しても、頼み直したときに漏れないように）
 * events は user・workflow・result・error の記録（古い順。ほかの種類が混ざってもよい）
 */
export function workflowsToResume(events: readonly ChatEvent[], chat: Pick<Chat, "provider" | "session_id">): WorkflowRunData[] {
  const marks = events.filter((e) => e.type === "user" || e.type === "workflow" || endsTurn(e));
  // 終わりの記録が続くのは、同じ作業（結果を書いたあとの後始末が失敗した・そのあとアプリが落ちた）なので、最後の 1 つで数える
  const ends = marks.filter((e, i) => endsTurn(e) && !(marks[i + 1] && endsTurn(marks[i + 1])));
  const last = ends.pop();
  if (!last || (last.type === "result" && last.data.status === "completed")) return [];
  while (waitsToContinue(ends.at(-1))) ends.pop();
  const since = ends.at(-1)?.id ?? 0;
  const rows = events.filter((e) => e.type === "workflow");
  const runs = rows.map((e) => e.data);
  const asked = new Set(events.flatMap((e) => (e.type === "user" && e.id > since ? (e.data.resume_workflows ?? []) : [])));
  return rows.filter((e) => (asked.has(e.data.task_id) || (e.id > since && e.data.status !== "stopped")) && resumable(e.data, runs, chat)).map((e) => e.data);
}

/** ［再開］の出し方（hidden = 出さない / ready = 押せる / asked = もう頼んで、結果を待っている） */
export type WorkflowResumeState = "hidden" | "ready" | "asked";

/** 再開を頼んだワークフロー（task_id）: 頼んだ発言のあと、その作業がまだ終わっていないものと、これから送るもの */
export function resumeAskedOf(events: readonly ChatEvent[], live: Pick<ChatLive, "queue" | "now">): ReadonlySet<string> {
  const end = events.findLastIndex(endsTurn);
  const told = events.slice(end + 1).flatMap((e) => (e.type === "user" ? (e.data.resume_workflows ?? []) : []));
  const waiting = [...live.now, ...live.queue.messages, ...live.queue.sending].flatMap((m) => m.resume_workflows ?? []);
  return new Set([...told, ...waiting]);
}

/**
 * ［再開］の出し方。止まった作業を Kickoff が自動で続ける間（通信が戻るのを待つ・片付けを待つ・再開の指示を送っている）は、
 * 同じものを 2 回頼まないように出さない。人の答えや使用枠を待つ間は、待たずに押せる。asked は resumeAskedOf の答え
 */
export function resumeStateOf(
  run: WorkflowRunData,
  { runs, chat, asked, wait }: { runs: readonly WorkflowRunData[]; chat: Pick<Chat, "provider" | "session_id">; asked: ReadonlySet<string>; wait: ChatLive["resume_wait"] },
): WorkflowResumeState {
  if (!resumable(run, runs, chat)) return "hidden";
  if (asked.has(run.task_id)) return "asked";
  return wait?.kind === "reconnect" || wait?.kind === "workplace" || wait?.kind === "resuming" ? "hidden" : "ready";
}

/** 何件かをまとめた［再開］の出し方: 押せるものが 1 件でもあれば押せる。どれも押せず、頼んだものがあれば「頼みました」 */
export function resumeStateOfAll(taskIds: readonly string[], given: Parameters<typeof resumeStateOf>[1]): WorkflowResumeState {
  const states = given.runs.filter((run) => taskIds.includes(run.task_id)).map((run) => resumeStateOf(run, given));
  return states.includes("ready") ? "ready" : states.includes("asked") ? "asked" : "hidden";
}

/** サブエージェント 1 つの結果（stopped = ワークフローが終わったのに、終わっていない） */
export const agentStateIn = (run: Pick<WorkflowRunData, "status">, agent: WorkflowAgent): WorkflowAgent["state"] | "stopped" => (agent.state === "running" && run.status !== "running" ? "stopped" : agent.state);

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
