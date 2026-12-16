import fs from "node:fs/promises";
import type { TodoSnapshotItem, TodoUpdate } from "@shared/ai/turnEvents";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import { toolUse } from "@shared/ai/claudeTools";
import type { StopReason, ToolCall } from "./protocol";

/**
 * ACP に決まりのない、CLI ごとのツールの読み方（AcpAgentSpec が持つ）: サブエージェントの起動と、計画モードで書いた計画の文書。
 * どちらも Kickoff の記録は Claude Code の形（Agent・ExitPlanMode）にそろえる（画面のサブエージェントの行・計画の行がその名前を前提にしているため）
 */

/** サブエージェントを起動するツールの呼び出し（依頼の文と種類は分かったときだけ） */
export interface AcpSubagentCall {
  description: string;
  prompt: string | null;
  subagentType: string | null;
}

/** サブエージェント内ツール ID の発行済み実 ID 列（複数 diff 時は #0/#1 等を含む）・完了済み共有状態 */
export interface AcpSubagentToolState {
  emitted: Map<string, readonly string[]>;
  closed: Set<string>;
}

/** サブエージェントの個体と実行値（会話 ID・モデル・深さ）と内部ステップを裏の記録から補う係 */
export interface AcpSubagentTracker {
  noteLaunch(toolCallId: string, call: AcpSubagentCall): void;
  dropLaunch?(toolCallId: string): void;
  resolveSession(subSessionId: string): string | null;
  isClosed?(toolCallId: string): boolean;
  stop(stopReason?: StopReason): void;
}

/** 計画モードで CLI が書いた計画の文書（場所と、ツールの入力に載っていた中身。なければ null） */
export interface AcpPlanFile {
  path: string;
  content: string | null;
}

/** CLI ごとの見分け（AcpAgentSpec の subagentOf・planFileOf。cwd は題の相対パスを読む作業フォルダ） */
export interface DelegationHooks {
  subagentOf?(call: ToolCall): AcpSubagentCall | null;
  planFileOf?(call: ToolCall, cwd: string): AcpPlanFile | null;
  todosOf?(call: ToolCall): TodoSnapshotItem[] | null;
  cwd: string;
}

/** サブエージェントの起動を Claude Code の Agent の形に */
export const subagentTool = (s: AcpSubagentCall) =>
  toolUse.agent(s.description, { ...(s.prompt ? { prompt: s.prompt } : {}), ...(s.subagentType ? { subagent_type: s.subagentType } : {}) });

/**
 * 作業が end_turn で終わったら、起動したサブエージェントの結果を出す（呼び出しはすぐ「終わった」と届くが、中のツールはそのあとに届くので、
 * 作業の終わりまで作業中に見せる）。止めた・失敗したら出さない（記録の result で中断に数える）
 */
export function endSubagents(
  cb: Pick<ProviderCallbacks, "emit">,
  state: { subagents: string[]; subagentTracker?: Pick<AcpSubagentTracker, "isClosed"> | null },
  stop: StopReason,
): void {
  if (stop === "end_turn") {
    for (const id of state.subagents) {
      if (state.subagentTracker?.isClosed?.(id)) continue;
      cb.emit({ type: "tool_result", tool_use_id: id, content: "", is_error: false });
    }
  }
  state.subagents = [];
}

/** 計画の文書を読む上限（全部を記録に入れる。これを超えたらツールの入力に載っていた中身を使う） */
const MAX_PLAN_BYTES = 512 * 1024;

/**
 * 計画モードの作業が end_turn で終わったら、書いた計画の文書を Claude Code の ExitPlanMode の形で記録に出す（承認は聞かない。
 * 画面は計画の文書を開くリンクと「この計画で進める」を出す）。中身は文書の最後の形を読み、読めなければツールの入力に載っていた中身
 */
export async function emitPlan(cb: Pick<ProviderCallbacks, "emit">, plan: AcpPlanFile | null, stop: StopReason, id: string): Promise<void> {
  if (!plan || stop !== "end_turn") return;
  const stat = await fs.stat(plan.path).catch(() => null);
  const read = stat && stat.size <= MAX_PLAN_BYTES ? await fs.readFile(plan.path, "utf8").catch(() => null) : null;
  cb.emit({ type: "tool_use", id, ...toolUse.exitPlanMode(read ?? plan.content ?? "", plan.path) });
  cb.emit({ type: "tool_result", tool_use_id: id, content: "", is_error: false });
}

/**
 * toolCallId 付き ToDo 通知を親の tool_call 観測まで保留し、サブエージェントの分なら破棄する
 * （session/update と cursor/update_todos のどちらが先に届いても漏らさない）
 */
export interface PendingTodoState {
  ownToolCalls: Set<string>;
  foreignToolCalls: Set<string>;
  pendingTodos: Map<string, TodoUpdate[]>;
}

export function emitOrQueueTodos(state: PendingTodoState, cb: Pick<ProviderCallbacks, "todos">, update: TodoUpdate, toolCallId?: string): void {
  if (!toolCallId) {
    cb.todos?.(update);
    return;
  }
  if (state.foreignToolCalls.has(toolCallId)) return;
  if (state.ownToolCalls.has(toolCallId)) {
    cb.todos?.(update);
    return;
  }
  const list = state.pendingTodos.get(toolCallId);
  if (list) list.push(update);
  else state.pendingTodos.set(toolCallId, [update]);
}
