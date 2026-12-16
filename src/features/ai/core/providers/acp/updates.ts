import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import type { TodoUpdate } from "@shared/ai/turnEvents";
import { blockText, clipToolResult, setCompacting } from "@/features/ai/core/providers/shared/events";
import type { ToolCall } from "./protocol";
import { subagentTool, type AcpPlanFile, type AcpSubagentToolState, type AcpSubagentTracker, type DelegationHooks } from "./delegation";
import { callAsTools, resultText, waitsForDiff } from "./toolCall";

export { callAsTools, commandOf, mcpToolOf, pathsOf } from "./toolCall";

/**
 * ACP の session/update を Kickoff の記録（ChatEvent）にする。名前と入力の形は Claude Code にそろえる（Codex・Copilot と同じ決まり。
 * 画面のツールの表示・ターンの変更カードが Claude Code の名前を前提にしているため）: 流す = Bash（command）、ファイルの変更 = Write（新しいファイル）/
 * Edit（old_string / new_string）/ 消す = MultiEdit（deleted）、読む = Read、探す = Grep、取ってくる = WebFetch、
 * MCP のツール = mcp__<サーバー>__<ツール>（コアの MCP サーバーの呼び出しと分かれば）
 */

/** 1 回の実行の間だけ持つ変換の状態 */
export interface UpdateState {
  /** ツールの呼び出し（届いた欄を重ねたもの）と、記録に出したか・発行済み ID・直近に送った ToDo の印 */
  tools: Map<string, { call: ToolCall; emitted: boolean; done: boolean; emittedIds?: string[]; todosSig?: string }>;
  /** いま開いている親のセッション ID（ToDo 通知の送信元） */
  sessionId: string | null;
  /** 親のセッションで確認したツール呼び出し ID と、保留中の ToDo 通知 */
  ownToolCalls: Set<string>;
  /** ほかのセッションから届いたツール呼び出し ID（サブエージェントの cursor/update_todos を弾くため） */
  foreignToolCalls: Set<string>;
  pendingTodos: Map<string, TodoUpdate[]>;
  /** 書きかけの返答・思考（次の塊の種類が変わったら記録に出す） */
  text: string;
  thought: string;
  /** 最後に出した返答の文（結果の文） */
  lastText: string;
  /** 最後のコンテキストの大きさ */
  usage: { used: number; size: number } | null;
  /** これまでの費用（エージェントが知らせたとき。USD だけ） */
  costUsd: number | undefined;
  compacting: boolean;
  /** 手で頼んだ圧縮か */
  manualCompact: boolean;
  /** エージェントの圧縮の知らせ（compaction_update）で圧縮の記録を出したか（出していなければ、手で頼んだ圧縮の終わりに Kickoff が出す。compact.ts） */
  compacted: boolean;
  /** コアの MCP サーバーの名前（MCP のツールの見分けに使う） */
  mcpServers: string[];
  /** CLI ごとのサブエージェント・計画の文書の見分け */
  hooks: DelegationHooks;
  /** この作業で起動したサブエージェントの呼び出し ID（結果は作業の終わりに出す） */
  subagents: string[];
  /** サブエージェントの会話 ID → 起動した呼び出し ID（並行起動時に個々のカードを取り違えないための対応表） */
  subagentSessions: Map<string, string>;
  /** サブエージェント内ツール ID の発行・完了済み共有状態（ACP 経由とローカル記録経由の重複を防ぐ） */
  subagentTools: AcpSubagentToolState;
  /** ローカル実行記録からサブエージェントの会話 ID・モデル・深さを補う係 */
  subagentTracker: AcpSubagentTracker | null;
  /** この作業で書いた計画の文書（最後のもの） */
  planFile: AcpPlanFile | null;
  /**
   * いまの指示の中で Kickoff が断ったツールの呼び出し ID（スコープごと: 親は ""、サブエージェントはその会話 ID）。
   * 指示の終わりで空にする。CLI は 1 つ断られると一緒に頼んだほかのツールも止め、止めたツールは中身のない failed で返すので、
   * それを「実行されなかった」と見分けるのに使う
   */
  rejected: Map<string, Set<string>>;
}

export const createUpdateState = (mcpServers: string[], hooks: DelegationHooks = { cwd: "" }): UpdateState => ({
  tools: new Map(), sessionId: null, ownToolCalls: new Set(), foreignToolCalls: new Set(), pendingTodos: new Map(),
  text: "", thought: "", lastText: "", usage: null, costUsd: undefined,
  compacting: false, manualCompact: false, compacted: false, mcpServers, hooks,
  subagents: [], subagentSessions: new Map(), subagentTools: { emitted: new Map(), closed: new Set() }, subagentTracker: null, planFile: null, rejected: new Map(),
});

/** サブエージェントのツール ID（すでに `<会話ID>:` プレフィックス付きなら二重に付けない） */
export function toolKey(toolCallId: string, nested?: { sessionId: string }): string {
  if (!nested) return toolCallId;
  return toolCallId.startsWith(`${nested.sessionId}:`) ? toolCallId : `${nested.sessionId}:${toolCallId}`;
}

/** 断られたツールの ID をスコープ（親 "" またはサブエージェント会話 ID）ごとに覚える */
export function noteRejected(state: UpdateState, scope: string, key: string): void {
  let set = state.rejected.get(scope);
  if (!set) {
    set = new Set();
    state.rejected.set(scope, set);
  }
  set.add(key);
}

/** 一緒に頼んだツールが断られ、CLI が止めたツールの結果の文（中身のない failed。何が起きたかを AI と利用者に分かるように） */
export const SKIPPED_AFTER_REJECT = "実行されませんでした（一緒に頼んだツールが断られたため）";

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** 書きかけの返答・思考を記録に出す */
export function flushText(cb: ProviderCallbacks, state: UpdateState): void {
  if (state.thought.trim()) cb.emit({ type: "thinking", text: state.thought.trim() });
  state.thought = "";
  if (state.text.trim()) {
    cb.emit({ type: "text", text: state.text });
    state.lastText = state.text;
  }
  state.text = "";
}

/**
 * ツールの呼び出しが届いた・変わった。nested はほかの会話（サブエージェント）のツール: 起動した呼び出しの下に出し、ID は会話ごとに分ける。
 * サブエージェントの起動は Agent の形で出し、結果は作業の終わりに出す（delegation.ts）。計画の文書を書いたら覚える
 */
function toolUpdate(update: ToolCall, cb: ProviderCallbacks, state: UpdateState, nested?: { parent: string; sessionId: string }): void {
  // サブエージェントのツール通知が親の書きかけテキスト・思考を途中で分断しないようにする
  if (!nested) flushText(cb, state);
  const key = toolKey(update.toolCallId, nested);
  const entry = state.tools.get(key) ?? { call: { toolCallId: update.toolCallId }, emitted: false, done: false };
  const defined = Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined && v !== null)) as Partial<ToolCall>;
  entry.call = { ...entry.call, ...defined };
  state.tools.set(key, entry);
  if (!nested) {
    state.ownToolCalls.add(update.toolCallId);
    const queued = state.pendingTodos.get(update.toolCallId);
    if (queued) { state.pendingTodos.delete(update.toolCallId); for (const u of queued) cb.todos?.(u); }
  }
  const call = entry.call;
  if (call.kind === "think") return;
  const subagent = nested ? null : (state.hooks.subagentOf?.(call) ?? null);
  const plan = nested ? null : (state.hooks.planFileOf?.(call, state.hooks.cwd) ?? null);
  if (plan) state.planFile = plan;
  if (!nested && state.sessionId && state.hooks.todosOf) {
    const items = state.hooks.todosOf(call);
    if (items !== null) {
      const sig = JSON.stringify(items);
      if (entry.todosSig !== sig) { entry.todosSig = sig; cb.todos?.({ session_id: state.sessionId, items, merge: false }); }
    }
  }
  const tools = subagent ? [subagentTool(subagent)] : callAsTools(call, state.mcpServers);
  const ids = tools.map((_, i) => (tools.length > 1 ? `${key}#${i}` : key));
  const parent = nested ? { parent: nested.parent } : {};
  if (!entry.emitted && !waitsForDiff(call)) {
    entry.emitted = true;
    if (nested) {
      const existing = state.subagentTools.emitted.get(key);
      if (existing) {
        entry.emittedIds = [...existing];
      } else {
        state.subagentTools.emitted.set(key, ids);
        entry.emittedIds = ids;
        tools.forEach((t, i) => cb.emit({ type: "tool_use", id: ids[i], name: t.name, input: t.input, ...parent }));
      }
    } else {
      entry.emittedIds = ids;
      tools.forEach((t, i) => cb.emit({ type: "tool_use", id: ids[i], name: t.name, input: t.input, ...parent }));
      if (subagent) { state.subagents.push(key); state.subagentTracker?.noteLaunch(key, subagent); }
    }
  }
  if (entry.emitted && !entry.done && (call.status === "completed" || call.status === "failed")) {
    entry.done = true;
    const failed = call.status === "failed";
    // 起動できたサブエージェントの結果は、中のツールが届き終わる作業の終わり（またはローカル記録の完了検知）まで待つ
    if (subagent && !failed) { state.subagentTracker?.noteLaunch(key, subagent); return; }
    if (subagent) { state.subagents = state.subagents.filter((id) => id !== key); state.subagentTracker?.dropLaunch?.(key); }
    if (nested) {
      if (state.subagentTools.closed.has(key)) return;
      state.subagentTools.closed.add(key);
    }
    const scope = nested ? nested.sessionId : "";
    const scopeRejected = state.rejected.get(scope);
    // 中身のない failed は、同じスコープ内でほかのツールを断ったあとなら CLI が止めたもの（断ったツールそのものは CLI が理由を書いてくる）
    const skipped = failed && Boolean(scopeRejected && scopeRejected.size > 0 && !scopeRejected.has(key));
    const content = clipToolResult(resultText(call)) || (skipped ? SKIPPED_AFTER_REJECT : failed ? "失敗しました" : "");
    const targetIds = nested ? (entry.emittedIds ?? state.subagentTools.emitted.get(key) ?? ids) : (entry.emittedIds ?? ids);
    for (const id of targetIds) cb.emit({ type: "tool_result", tool_use_id: id, content, is_error: failed, ...parent });
  }
}

/** まだどの別セッションにも紐づいておらず未完了の単独サブエージェント（孫や別個体への誤配属を防ぐ） */
function singleUnboundSubagent(state: UpdateState): string | undefined {
  if (state.subagents.length !== 1) return undefined;
  const only = state.subagents[0];
  if (state.subagentTracker?.isClosed?.(only)) return undefined;
  for (const bound of state.subagentSessions.values()) {
    if (bound === only) return undefined;
  }
  return only;
}

/**
 * ほかの会話（CLI がサブエージェントに開いた会話）の知らせ: 個体対応済みのカード（未紐づけ・未完了の単独起動を含む）の下に出す
 * （発言・考え・使用量は親の会話のものではないので出さない。該当カードがなければ読み飛ばす）
 */
export function foreignUpdate(update: Record<string, unknown> & { sessionUpdate: string }, cb: ProviderCallbacks, state: UpdateState, sessionId: string): void {
  if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") return;
  const callId = str(update.toolCallId);
  if (callId) { state.foreignToolCalls.add(callId); state.pendingTodos.delete(callId); }
  // 並行起動時は会話 ID と対応付いたカードにだけ流し、既紐づけ済み・完了済みカードへ未解決の子孫や別個体を混ぜない
  const parent = state.subagentSessions.get(sessionId) ?? state.subagentTracker?.resolveSession(sessionId) ?? singleUnboundSubagent(state);
  if (!parent) return;
  toolUpdate(update as unknown as ToolCall, cb, state, { parent, sessionId });
}

/** session/update を記録にする（usage・圧縮・返答・思考・ツール。ほかは読み飛ばす） */
export function sessionUpdate(update: Record<string, unknown> & { sessionUpdate: string }, cb: ProviderCallbacks, state: UpdateState): void {
  switch (update.sessionUpdate) {
    case "agent_message_chunk": {
      if (state.thought) flushText(cb, state);
      const chunk = blockText(update.content);
      state.text += chunk;
      cb.stream?.(chunk);
      return;
    }
    case "agent_thought_chunk":
      if (state.text) flushText(cb, state);
      state.thought += blockText(update.content);
      return;
    case "tool_call":
    case "tool_call_update":
      toolUpdate(update as unknown as ToolCall, cb, state);
      return;
    case "usage_update": {
      const used = Number(update.used);
      const size = Number(update.size);
      state.usage = { used, size };
      const cost = update.cost as { amount: number; currency: string } | null | undefined;
      if (cost && cost.currency === "USD") state.costUsd = cost.amount;
      return;
    }
    case "compaction_update": {
      const status = String(update.status);
      if (status === "in_progress") {
        setCompacting(state, cb, true);
        return;
      }
      if (status === "completed") {
        cb.emit({ type: "compact", trigger: state.manualCompact ? "manual" : "auto", pre_tokens: state.usage?.used ?? 0 });
        state.compacted = true;
      }
      else if (status === "failed" && update.error) cb.compactFailed?.(String(update.error));
      setCompacting(state, cb, false);
      return;
    }
    case "notice": {
      const title = String(update.title ?? "");
      const description = update.description ? `（${String(update.description)}）` : "";
      if (title) cb.emit({ type: "notice", message: `${title}${description}` });
      return;
    }
  }
}
