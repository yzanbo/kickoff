import { asRecord } from "@shared/foundation/record";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import type { TodoUpdate } from "@shared/ai/turnEvents";
import { blockText, clipToolResult, setCompacting } from "@/features/ai/core/providers/shared/events";
import type { ToolCall, ToolCallContent } from "./protocol";
import { subagentTool, type AcpPlanFile, type AcpSubagentTracker, type DelegationHooks } from "./delegation";
import { toolUse } from "@shared/ai/claudeTools";

/**
 * ACP の session/update を Kickoff の記録（ChatEvent）にする。名前と入力の形は Claude Code にそろえる（Codex・Copilot と同じ決まり。
 * 画面のツールの表示・ターンの変更カードが Claude Code の名前を前提にしているため）: 流す = Bash（command）、ファイルの変更 = Write（新しいファイル）/
 * Edit（old_string / new_string）/ 消す = MultiEdit（deleted）、読む = Read、探す = Grep、取ってくる = WebFetch、
 * MCP のツール = mcp__<サーバー>__<ツール>（コアの MCP サーバーの呼び出しと分かれば）
 */

/** 1 回の実行の間だけ持つ変換の状態 */
export interface UpdateState {
  /** ツールの呼び出し（届いた欄を重ねたもの）と、記録に出したか・直近に送った ToDo の印 */
  tools: Map<string, { call: ToolCall; emitted: boolean; done: boolean; todosSig?: string }>;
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
  /** ローカル実行記録からサブエージェントの会話 ID・モデル・深さを補う係 */
  subagentTracker: AcpSubagentTracker | null;
  /** この作業で書いた計画の文書（最後のもの） */
  planFile: AcpPlanFile | null;
  /**
   * いまの指示の中で Kickoff が断ったツールの呼び出し ID（指示の終わりで空にする）。CLI は 1 つ断られると一緒に頼んだほかのツールも止め、
   * 止めたツールは中身のない failed で返すので、それを「実行されなかった」と見分けるのに使う
   */
  rejected: Set<string>;
}

export const createUpdateState = (mcpServers: string[], hooks: DelegationHooks = { cwd: "" }): UpdateState => ({
  tools: new Map(), sessionId: null, ownToolCalls: new Set(), foreignToolCalls: new Set(), pendingTodos: new Map(),
  text: "", thought: "", lastText: "", usage: null, costUsd: undefined,
  compacting: false, manualCompact: false, compacted: false, mcpServers, hooks, subagents: [], subagentSessions: new Map(), subagentTracker: null, planFile: null, rejected: new Set(),
});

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

/** コマンドの文（rawInput の command・agy の CommandLine。配列ならつなぐ。なければ題） */
export function commandOf(call: ToolCall): string {
  const raw = asRecord(call.rawInput);
  const command = raw.command ?? raw.cmd ?? raw.CommandLine;
  if (Array.isArray(command)) return command.map(String).join(" ");
  return str(command) ?? call.title ?? "";
}

/**
 * 書く・読むファイル（差分・場所・rawInput の file_path / path。agy は頭が大文字の欄で、読むツールは Path・書くツールは TargetFile。
 * 場所（locations）を付けない頼みでも、守りがパスに当たるように読む）
 */
export function pathsOf(call: ToolCall): string[] {
  const raw = asRecord(call.rawInput);
  const fromDiff = (call.content ?? []).flatMap((c) => (c.type === "diff" ? [c.path] : []));
  const fromLocations = (call.locations ?? []).map((l) => l.path);
  const fromInput = [str(raw.file_path), str(raw.path), str(raw.destination), str(raw.new_path), str(raw.Path), str(raw.TargetFile)].filter((p): p is string => Boolean(p));
  return [...new Set([...fromDiff, ...fromLocations, ...fromInput])];
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * コアの MCP サーバーのツールなら、サーバーとツールの名前。名前・題の書き方は CLI ごとに違う（mcp__<サーバー>__<ツール>・
 * Cursor の <サーバー>/<ツール>・agy の題 "Run mcp_<サーバー>_<ツール>"）。サーバーの名前は語の頭からだけ見る
 * （ほかの MCP サーバーのツールの名前の途中にコアのサーバーの名前があっても、コアのツールとして聞かずに通さないため）
 */
export function mcpToolOf(call: ToolCall, servers: string[]): { server: string; tool: string } | null {
  // ラッパーの呼び先は入力にある。外部サーバーや不正な入力を、表示用の題でコアの呼び出しと判定し直さない。
  if (call.name === "call_mcp_tool") {
    const { ServerName: server, ToolName: tool } = asRecord(call.rawInput);
    return typeof server === "string" && servers.includes(server) && typeof tool === "string" && /^[A-Za-z0-9_-]+$/.test(tool)
      ? { server, tool }
      : null;
  }
  // agy は Lazy MCP のツール定義を read_file で読む。その題にサーバー名が入っても、ファイルの読み取りの守りを当てる。
  if (call.name === "read_file" && call.kind === "read") return null;
  const runMcp = /^Run ([A-Za-z0-9_-]+) from MCP server (\S+)$/;
  const explicit = runMcp.exec(call.title ?? "") ?? runMcp.exec(call.name ?? "");
  if (explicit) return servers.includes(explicit[2]) ? { server: explicit[2], tool: explicit[1] } : null;
  const label = `${call.name ?? ""} ${call.title ?? ""}`;
  const prefixed = /mcp__([A-Za-z0-9_-]+?)__([A-Za-z0-9_-]+)/.exec(label);
  if (prefixed && servers.includes(prefixed[1])) return { server: prefixed[1], tool: prefixed[2] };
  for (const server of servers) {
    const m = new RegExp(`(?:^|[^A-Za-z0-9_-]|(?<![A-Za-z0-9_-])mcp_)${escapeRegExp(server)}[/.:_ -]+([A-Za-z0-9_-]+)`).exec(label);
    if (m) return { server, tool: m[1] };
  }
  return null;
}

function mcpArguments(rawInput: unknown): Record<string, unknown> {
  const args = asRecord(rawInput).Arguments;
  if (typeof args !== "string") return asRecord(args);
  try {
    return asRecord(JSON.parse(args));
  } catch {
    return {};
  }
}

/** ツールの呼び出しを Claude Code の形（名前・入力）にする（ファイルの変更は差分ごとに分ける） */
export function callAsTools(call: ToolCall, servers: string[]): { name: string; input: Record<string, unknown> }[] {
  const mcp = mcpToolOf(call, servers);
  if (call.name === "call_mcp_tool") {
    const name = mcp ? `mcp__${mcp.server}__${mcp.tool}` : call.name;
    return [{ name, input: mcpArguments(call.rawInput) }];
  }
  if (mcp) return [{ name: `mcp__${mcp.server}__${mcp.tool}`, input: asRecord(call.rawInput) }];
  const diffs = (call.content ?? []).filter((c): c is Extract<ToolCallContent, { type: "diff" }> => c.type === "diff");
  const path = pathsOf(call)[0] ?? "";
  switch (call.kind) {
    case "execute":
      return [toolUse.bash(commandOf(call))];
    case "edit":
      if (diffs.length === 0) return [toolUse.edit(path)];
      return diffs.map((d) => (d.oldText == null ? toolUse.write(d.path, d.newText) : toolUse.edit(d.path, { old_string: d.oldText, new_string: d.newText })));
    case "delete":
      return [toolUse.multiEdit(path, [{ old_string: diffs[0]?.oldText ?? "", new_string: "" }], { deleted: true })];
    case "read":
      return [toolUse.read(path)];
    case "search":
      return [toolUse.grep(str(asRecord(call.rawInput).pattern) ?? str(asRecord(call.rawInput).query) ?? call.title ?? "", path || undefined)];
    case "fetch":
      return [toolUse.webFetch(str(asRecord(call.rawInput).url) ?? call.title ?? "")];
    default:
      return [{ name: call.name || call.title || "Tool", input: { ...asRecord(call.rawInput), ...(call.title ? { description: call.title } : {}) } }];
  }
}

/** ツールの結果の文（文の塊・rawOutput。差分は文にしない） */
function resultText(call: ToolCall): string {
  const blocks = (call.content ?? []).flatMap((c) => (c.type === "content" ? [blockText(c.content)] : []));
  if (blocks.length > 0) return blocks.join("\n");
  const out = call.rawOutput;
  if (typeof out === "string") return out;
  const raw = asRecord(out);
  const textOut = str(raw.output) ?? str(raw.stdout) ?? str(raw.text) ?? str(raw.content);
  if (textOut !== undefined) return textOut;
  return out === undefined || out === null ? "" : JSON.stringify(out);
}

/** ファイルを変えるツールは差分が届くまで記録に出さない（Claude Code の編集の形にするため） */
const waitsForDiff = (call: ToolCall) => (call.kind === "edit" || call.kind === "delete") && !(call.content ?? []).some((c) => c.type === "diff") && call.status !== "completed" && call.status !== "failed";

/**
 * ツールの呼び出しが届いた・変わった。nested はほかの会話（サブエージェント）のツール: 起動した呼び出しの下に出し、ID は会話ごとに分ける。
 * サブエージェントの起動は Agent の形で出し、結果は作業の終わりに出す（delegation.ts）。計画の文書を書いたら覚える
 */
function toolUpdate(update: ToolCall, cb: ProviderCallbacks, state: UpdateState, nested?: { parent: string; sessionId: string }): void {
  flushText(cb, state);
  const key = nested ? `${nested.sessionId}:${update.toolCallId}` : update.toolCallId;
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
    tools.forEach((t, i) => cb.emit({ type: "tool_use", id: ids[i], name: t.name, input: t.input, ...parent }));
    if (subagent) { state.subagents.push(key); state.subagentTracker?.noteLaunch(key, subagent); }
  }
  if (entry.emitted && !entry.done && (call.status === "completed" || call.status === "failed")) {
    entry.done = true;
    const failed = call.status === "failed";
    // 起動できたサブエージェントの結果は、中のツールが届き終わる作業の終わりまで待つ
    if (subagent && !failed) { state.subagentTracker?.noteLaunch(key, subagent); return; }
    if (subagent) { state.subagents = state.subagents.filter((id) => id !== key); state.subagentTracker?.dropLaunch?.(key); }
    // 中身のない failed は、いまの指示でほかのツールを断ったあとなら CLI が止めたもの（断ったツールそのものは CLI が理由を書いてくる）
    const skipped = failed && state.rejected.size > 0 && !state.rejected.has(update.toolCallId);
    const content = clipToolResult(resultText(call)) || (skipped ? SKIPPED_AFTER_REJECT : failed ? "失敗しました" : "");
    for (const id of ids) cb.emit({ type: "tool_result", tool_use_id: id, content, is_error: failed, ...parent });
  }
}

/**
 * ほかの会話（CLI がサブエージェントに開いた会話）の知らせ: ツールだけを、この作業でいちばん新しく起動したサブエージェントの下に出す
 * （発言・考え・使用量は親の会話のものではないので出さない。サブエージェントを起動していなければ読み飛ばす）
 */
export function foreignUpdate(update: Record<string, unknown> & { sessionUpdate: string }, cb: ProviderCallbacks, state: UpdateState, sessionId: string): void {
  if (update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") return;
  const callId = str(update.toolCallId);
  if (callId) { state.foreignToolCalls.add(callId); state.pendingTodos.delete(callId); }
  // 並行起動時は会話 ID と対応付いたカードにだけ流し、未対応の複数起動で別カードへ混ぜない
  const parent = state.subagentSessions.get(sessionId) ?? state.subagentTracker?.resolveSession(sessionId) ?? (state.subagents.length === 1 ? state.subagents[0] : undefined);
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
